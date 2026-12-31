/* Meter Control v2 — user-facing application layer.
 * Uses the existing IndexedDB repository so v1.11 data remains available.
 */
(function () {
  'use strict';
  const TYPES = ['electricity', 'water', 'gas'];
  const ICONS = { electricity: '⚡', water: '💧', gas: '🔥' };
  const TITLES = { electricity: 'Электричество', water: 'Вода', gas: 'Газ' };
  const state = { apartments: [], apartmentId: null, meters: {}, tariffs: [], readings: [], pending: [], settings: {}, migration: null, view: 'home', editId: null, selectedType: 'electricity', selectedPendingId: null, month: monthNow(), queueBusy: false, cropTargetType: 'pending', cropPhotoId: null };
  const $ = (id) => document.getElementById(id);
  function monthNow(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'); }
  function dateNow() { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function uid(prefix) { return (prefix || 'id')+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function n(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; }
  function fmt(v) { return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3}).format(n(v)); }
  function money(v) { return new Intl.NumberFormat('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n(v))+' '+(state.settings.currency || '₴'); }
  function apt() { return state.apartments.find(a => a.id === state.apartmentId) || state.apartments.find(a => !a.archivedAt) || state.apartments[0]; }
  function meter(type) { return state.meters[type] || Storage.DEFAULT_METERS[type] || {name:TITLES[type],unit:type==='electricity'?'кВт·ч':'м³',initialReading:0,tariff:0}; }
  function activeTypes() { const a=apt(); return (a && Array.isArray(a.meterTypes) ? a.meterTypes : TYPES).filter(t=>TYPES.includes(t)); }
  function notify(msg, bad) { const el=$('mc2-toast'); if(!el)return; el.textContent=msg; el.className='mc2-toast show'+(bad?' bad':''); clearTimeout(notify.timer); notify.timer=setTimeout(()=>el.className='mc2-toast',3200); }
  function latest(type) { return state.readings.filter(r=>r.meterType===type).sort((a,b)=>String(b.date).localeCompare(String(a.date)) || String(b.createdAt||'').localeCompare(String(a.createdAt||'')))[0] || null; }
  function ordered(type) { return state.readings.filter(r=>r.meterType===type).sort((a,b)=>String(a.date).localeCompare(String(b.date)) || String(a.createdAt||'').localeCompare(String(b.createdAt||''))); }
  function tariffAt(type,date) { return Calculations.getTariffForDate(type,date,state.meters,state.tariffs); }
  function exactMonth(type,month) {
    const result=Calculations.calculateCalendarMonth({meterType:type,month,readings:state.readings,meters:state.meters,tariffHistory:state.tariffs});
    if(!result.available)return null;
    return {consumption:result.consumption,cost:result.cost,reason:result.reason};
  }
  async function reload() {
    state.apartments=await Storage.getApartments();
    if(!state.apartments.length) {
      const meters=await Storage.getMeters(), tariffs=await Storage.getTariffHistory();
      const id=uid('apt'); state.apartments=[{id,number:'Основная',name:'Основная квартира',meterTypes:TYPES.slice(),meters,tariffHistory:tariffs,createdAt:new Date().toISOString()}];
      await Storage.saveApartments(state.apartments);
      const old=await Storage.getAllReadings(); for(const r of old){if(!r.apartmentId){r.apartmentId=id;await Storage.saveReading(r);}}
    }
    const active=await Storage.getActiveApartmentId();
    state.apartmentId=state.apartments.some(a=>a.id===active&&!a.archivedAt)?active:(state.apartments.find(a=>!a.archivedAt)||state.apartments[0]).id;
    await Storage.setActiveApartmentId(state.apartmentId);
    const a=apt(); state.meters=a.meters || await Storage.getMeters(); state.tariffs=a.tariffHistory || await Storage.getTariffHistory();
    state.settings=await Storage.getSettings();
    state.readings=(await Storage.getAllReadings()).filter(r=>r.apartmentId===state.apartmentId);
    state.pending=(await Storage.getPendingPhotos()).filter(p=>p.apartmentId===state.apartmentId);
  }
  async function persistApartment() { const a=apt(); if(!a)return; a.meters=state.meters; a.tariffHistory=state.tariffs; await Storage.saveApartments(state.apartments); }
  function root() {
    if($('mc2-root'))return;
    const el=document.createElement('div'); el.id='mc2-root';
    el.innerHTML='<header class="mc2-header"><div><div class="mc2-brand">Meter Control <span>v'+Storage.APP_VERSION+'</span></div><div class="mc2-sub" id="mc2-apartment-label"></div></div><select id="mc2-apartment" aria-label="Квартира"></select></header><main id="mc2-main"></main><nav class="mc2-nav"><button data-view="home" class="active"><b>⌂</b><span>Главная</span></button><button data-view="history"><b>▤</b><span>История</span></button><button data-view="settings"><b>⚙</b><span>Настройки</span></button></nav><div id="mc2-toast" class="mc2-toast" role="status"></div><input id="mc2-camera" type="file" accept="image/*" capture="environment" multiple hidden><input id="mc2-gallery" type="file" accept="image/*" multiple hidden><div id="mc2-crop-modal" class="mc2-modal" hidden><div class="mc2-modal-card"><div class="mc2-modal-head"><b>Выдели область с цифрами</b><button data-action="close-crop" aria-label="Закрыть">✕</button></div><p class="mc2-muted">Потяни пальцем или мышью по фото. Оригинал останется без изменений.</p><canvas id="mc2-crop-canvas"></canvas><div class="mc2-crop-actions"><button class="mc2-secondary" data-action="reset-crop">Сбросить</button><button class="mc2-primary" data-action="save-crop">Сохранить фрагмент</button></div></div></div>';
    document.body.appendChild(el);
    const legacy=document.querySelector('.app-shell'); if(legacy)legacy.classList.add('mc2-legacy-hidden');
  }
  function navigate(view) { state.view=view; render(); document.querySelectorAll('.mc2-nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===view)); window.scrollTo(0,0); }
  function render() {
    const a=apt(); $('mc2-apartment-label').textContent=a ? (a.name || ('Квартира '+a.number)) : '';
    const sel=$('mc2-apartment'); sel.innerHTML=state.apartments.filter(x=>!x.archivedAt).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.number||x.name)+'</option>').join(''); sel.value=state.apartmentId; sel.hidden=state.apartments.filter(x=>!x.archivedAt).length<2;
    if(state.view==='home') renderHome(); else if(state.view==='history') renderHistory(); else if(state.view==='settings') renderSettings(); else if(state.view==='add') renderAdd(); else if(state.view==='queue') renderQueue(); else if(state.view==='detail') renderDetail(); 
  }
  function renderHome() {
    const month=state.month, results=activeTypes().map(t=>({type:t,calc:exactMonth(t,month)}));
    const total=results.reduce((s,x)=>s+(x.calc&&x.calc.cost!==null?x.calc.cost:0),0);
    const allCostsKnown=results.length>0&&results.every(x=>x.calc&&x.calc.cost!==null);
    $('mc2-main').innerHTML='<section class="mc2-month"><div class="mc2-kicker">ФАКТИЧЕСКИЕ ДАННЫЕ · '+esc(month)+'</div><div class="mc2-total">'+(allCostsKnown?money(total):'Недостаточно данных')+'</div><div class="mc2-sub">'+(allCostsKnown?'Общая стоимость за месяц':'Стоимость не рассчитана полностью: нужны точные граничные показания и действующий тариф')+'</div><div class="mc2-resource">'+results.map(x=>'<span>'+ICONS[x.type]+' '+TITLES[x.type]+': '+(x.calc?fmt(x.calc.consumption)+' '+meter(x.type).unit:'Недостаточно данных')+'</span>').join('')+'</div></section>'+(state.pending.length?'<button class="mc2-queue-banner" data-action="queue">📷 '+state.pending.length+' фото ожидают обработки <b>Открыть →</b></button>':'')+'<div class="mc2-section-head"><h2>Мои счётчики</h2><span>'+esc(aName())+'</span></div><div class="mc2-cards">'+activeTypes().map(t=>homeCard(t)).join('')+'</div>';
  }
  function aName(){const a=apt();return a?(a.name||'Квартира '+a.number):'';}
  function homeCard(type) {
    const m=meter(type), last=latest(type), month=exactMonth(type,state.month);
    const cost=month&&month.cost!==null?money(month.cost):(month?'Тариф не определён':'Недостаточно данных');
    return '<article class="mc2-meter"><div class="mc2-meter-top"><span>'+ICONS[type]+' '+esc(m.name||TITLES[type])+'</span><small>'+esc(m.unit)+'</small></div><div class="mc2-reading">'+(last?fmt(last.currentValue):fmt(m.initialReading))+'</div><div class="mc2-muted">'+(last?'Последнее показание · '+esc(last.date):(m.initialDate?'Начальное показание · '+esc(m.initialDate):'Показаний пока нет'))+'</div><div class="mc2-facts"><span>Расход за месяц</span><strong>'+(month?fmt(month.consumption)+' '+esc(m.unit):'Недостаточно данных')+'</strong><span>Стоимость</span><strong>'+esc(cost)+'</strong></div><button class="mc2-primary" data-add="'+type+'">＋ Внести показание</button></article>';
  }
  function renderAdd() {
    const editing=state.editId?state.readings.find(r=>r.id===state.editId):null;
    const type=editing?editing.meterType:state.selectedType, m=meter(type), last=latest(type);
    $('mc2-main').innerHTML='<button class="mc2-back" data-action="home">← Главная</button><h2>'+(editing?'Изменить показание':'Новое показание')+'</h2><div class="mc2-photo-panel"><div class="mc2-photo-title">Сначала фото счётчика</div><div class="mc2-photo-actions"><button data-action="camera">📷 Камера</button><button data-action="gallery">🖼 Галерея</button></div><p>Фото сохранится на устройстве сразу. Можно продолжить без интернета.</p><button class="mc2-link" data-action="queue">Очередь фотографий ('+state.pending.length+')</button></div><form id="mc2-reading-form" class="mc2-form"><label>Счётчик<select name="type">'+activeTypes().map(t=>'<option value="'+t+'" '+(t===type?'selected':'')+'>'+TITLES[t]+'</option>').join('')+'</select></label><label>Дата показания<input name="date" type="date" value="'+esc(editing?editing.date:dateNow())+'" required></label><label>Показание<input name="value" type="number" min="0" step="0.001" inputmode="decimal" placeholder="Введите цифры" value="'+(editing?esc(editing.currentValue):'')+'" required></label><div class="mc2-prev">Предыдущее показание: <b>'+fmt(last?last.currentValue:m.initialReading)+'</b> '+esc(m.unit)+'</div><label class="mc2-replacement"><input type="checkbox" name="replacement" '+(editing&&editing.isMeterReplaced?'checked':'')+'> Счётчик заменили</label><label id="mc2-old-final-wrap" '+(editing&&editing.isMeterReplaced?'':'hidden')+'>Последнее показание старого счётчика<input name="oldFinal" type="number" min="0" step="0.001" inputmode="decimal" value="'+(editing&&editing.oldFinalValue!=null?esc(editing.oldFinalValue):'')+'"></label><div class="mc2-form-actions"><button class="mc2-primary" type="submit">Сохранить показание</button><button type="button" class="mc2-secondary" data-action="home">Отмена</button></div></form>';
    $('mc2-reading-form').addEventListener('change',e=>{if(e.target.name==='type'){state.selectedType=e.target.value;renderAdd();}if(e.target.name==='replacement')$('mc2-old-final-wrap').hidden=!e.target.checked;});
    $('mc2-reading-form').addEventListener('submit',saveReading);
  }
  async function recalculateChain(type) {
    let previous=n(meter(type).initialReading);
    for(const r of ordered(type)) {
      const tariff=tariffAt(type,r.date);
      const consumption=r.isMeterReplaced?n(r.currentValue):n(r.currentValue)-previous;
      r.previousValue=previous;
      r.tariff=tariff;
      r.consumption=consumption;
      r.cost=tariff>0?consumption*tariff:null;
      r.updatedAt=new Date().toISOString();
      await Storage.saveReading(r);
      previous=n(r.currentValue);
    }
  }
  async function saveReading(e) {
    e.preventDefault(); const form=e.currentTarget, type=form.type.value, date=form.date.value, raw=form.value.value, value=Number(raw), replacement=form.replacement.checked, oldFinalRaw=form.oldFinal.value, oldFinal=oldFinalRaw===''?null:Number(oldFinalRaw);
    if(raw.trim()===''||!Number.isFinite(value)||value<0){notify('Проверь показание',true);return;}
    const rows=ordered(type), previous=rows.filter(r=>r.id!==state.editId&&r.date<=date).slice(-1)[0], prev=previous? n(previous.currentValue):n(meter(type).initialReading);
    if(meter(type).initialDate&&date<meter(type).initialDate&&!previous){notify('Дата показания не может быть раньше начальной даты счётчика',true);return;}
    if(value<prev&&!replacement){notify('Новое показание меньше предыдущего. Если счётчик заменили — отметь это отдельно.',true);return;}
    if(replacement&&(oldFinal===null||!Number.isFinite(oldFinal)||oldFinal<prev)){notify('Укажи корректное последнее показание старого счётчика',true);return;}
    const tariff=tariffAt(type,date), consumption=replacement?value:value-prev, now=new Date().toISOString();
    const old=state.editId?state.readings.find(r=>r.id===state.editId):null;
    const reading={...(old||{}),id:old?old.id:uid('reading'),apartmentId:state.apartmentId,apartmentNumber:apt().number,meterType:type,date,month:date.slice(0,7),currentValue:value,previousValue:prev,consumption,tariff,cost:tariff>0?consumption*tariff:null,isMeterReplaced:replacement,oldFinalValue:replacement?oldFinal:null,createdAt:old?old.createdAt:now,updatedAt:now,source:'manual',syncStatus:'local'};
    const photos=state.selectedPendingId?state.pending.filter(p=>p.id===state.selectedPendingId&&p.meterType===type):[];
    const photoIds=[];
    for(const p of photos){const id=uid('photo');await Storage.savePhoto({id,dataUrl:p.dataUrl,ocrDataUrl:p.ocrDataUrl||null,fileName:p.fileName||'meter-photo',createdAt:p.capturedAt||now,meterType:type,date});photoIds.push(id);await Storage.deletePendingPhoto(p.id);}
    if(photoIds.length)reading.photoIds=photoIds;
    await Storage.saveReading(reading);
    await recalculateChain(type);
    state.editId=null; state.selectedPendingId=null; await reload(); notify('Показание сохранено'); navigate('home');
  }
  function renderHistory() {
    const types=['all'].concat([...new Set(activeTypes().concat(state.readings.map(r=>r.meterType)))].filter(t=>TYPES.includes(t))); const list=state.readings.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    $('mc2-main').innerHTML='<h2>История показаний</h2><div class="mc2-filter"><select id="mc2-history-type">'+types.map(t=>'<option value="'+t+'">'+(t==='all'?'Все счётчики':TITLES[t])+'</option>').join('')+'</select><input id="mc2-history-month" type="month" value="'+esc(state.month)+'"></div><div class="mc2-history-list" id="mc2-history-list"></div>';
    const paint=()=>{const type=$('mc2-history-type').value,month=$('mc2-history-month').value;const rows=list.filter(r=>(type==='all'||r.meterType===type)&&(!month||r.month===month));$('mc2-history-list').innerHTML=rows.length?rows.map(r=>'<button class="mc2-history-row" data-detail="'+esc(r.id)+'"><span><b>'+ICONS[r.meterType]+' '+TITLES[r.meterType]+'</b><small>'+esc(r.date)+'</small></span><span><b>'+fmt(r.currentValue)+'</b><small>Расход '+fmt(r.consumption)+' '+esc(meter(r.meterType).unit)+'</small></span><span>›</span></button>').join(''):'<div class="mc2-empty">За этот период записей нет.</div>';};
    $('mc2-history-type').onchange=paint;$('mc2-history-month').onchange=paint;paint();
  }
  function renderDetail() {
    const r=state.readings.find(x=>x.id===state.editId); if(!r){navigate('history');return;}
    const m=meter(r.meterType), ids=Array.isArray(r.photoIds)?r.photoIds:(r.photoId?[r.photoId]:[]);
    $('mc2-main').innerHTML='<button class="mc2-back" data-action="history">← История</button><h2>'+ICONS[r.meterType]+' '+TITLES[r.meterType]+'</h2><article class="mc2-detail"><div><small>Дата</small><b>'+esc(r.date)+'</b></div><div><small>Показание</small><b>'+fmt(r.currentValue)+' '+esc(m.unit)+'</b></div><div><small>Предыдущее</small><b>'+fmt(r.previousValue)+'</b></div><div><small>Расход между показаниями</small><b>'+fmt(r.consumption)+' '+esc(m.unit)+'</b></div><div><small>Тариф</small><b>'+(n(r.tariff)>0?money(r.tariff):'Не задан')+'</b></div><div><small>Стоимость</small><b>'+(r.cost==null?'Не рассчитана':money(r.cost))+'</b></div></article><div class="mc2-detail-actions"><button class="mc2-primary" data-action="edit-reading" data-id="'+esc(r.id)+'">Редактировать</button><button class="mc2-secondary" data-action="photos" data-id="'+esc(r.id)+'">Фото ('+ids.length+')</button><button class="mc2-danger" data-action="delete-reading" data-id="'+esc(r.id)+'">Удалить</button></div><div id="mc2-photo-view"></div>';
  }
  async function renderPhotos(id) {
    const r=state.readings.find(x=>x.id===id),box=$('mc2-photo-view');if(!r||!box)return;
    const ids=Array.isArray(r.photoIds)?r.photoIds:(r.photoId?[r.photoId]:[]),photos=[];
    for(const pid of ids){const p=await Storage.getPhoto(pid);if(p)photos.push(p);}
    box.innerHTML=photos.map((p,i)=>'<article class="mc2-photo-pair"><div><small class="mc2-muted">Оригинал · фото '+(i+1)+'</small><img class="mc2-history-photo" src="'+p.dataUrl+'" alt="Оригинал фото счётчика"><div class="mc2-photo-tools"><button class="mc2-secondary" data-photo-rotate="'+esc(p.id)+'">↻ Повернуть на 90°</button><button class="mc2-secondary" data-photo-crop="'+esc(p.id)+'">Изменить фрагмент OCR</button></div></div>'+(p.ocrDataUrl?'<div><small class="mc2-muted">Фрагмент для OCR</small><img class="mc2-history-photo" src="'+p.ocrDataUrl+'" alt="Фрагмент OCR"></div>':'<p class="mc2-muted">Фрагмент OCR не задан. При распознавании используется оригинал.</p>')+'</article>').join('')||'<p class="mc2-muted">Фото не прикреплены.</p>';
  }
  async function rotateSavedPhoto(id) {
    const p=await Storage.getPhoto(id);if(!p||!p.dataUrl)return;
    try {
      p.dataUrl=await Camera.rotateImage(p.dataUrl,90);
      // Старый OCR-фрагмент относится к прежней ориентации, поэтому сбрасываем его.
      p.ocrDataUrl=null;p.cropRect=null;p.updatedAt=new Date().toISOString();
      await Storage.savePhoto(p);await renderPhotos(state.editId);notify('Оригинал повёрнут. Для OCR можно выделить новый фрагмент.');
    } catch(e) { notify('Не удалось повернуть фото: '+(e.message||e),true); }
  }
  async function openSavedPhotoCrop(id) {
    const p=await Storage.getPhoto(id);if(!p||!p.dataUrl){notify('Фото не найдено',true);return;}
    state.cropTargetType='saved';state.cropPhotoId=id;state.cropPendingId=null;state.cropRect=p.cropRect||null;state.cropStart=null;
    const modal=$('mc2-crop-modal'),canvas=$('mc2-crop-canvas'),img=new Image();
    img.onload=()=>{state.cropImage=img;canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;drawCropCanvas();modal.hidden=false;};
    img.onerror=()=>notify('Не удалось открыть фото',true);img.src=p.dataUrl;
    bindCropCanvas(canvas);
  }
  function cropPoint(e,canvas) {
    const r=canvas.getBoundingClientRect();
    return {x:Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))};
  }
  function drawCropCanvas() {
    const canvas=$('mc2-crop-canvas'),ctx=canvas&&canvas.getContext('2d');
    if(!canvas||!ctx||!state.cropImage)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(state.cropImage,0,0,canvas.width,canvas.height);
    if(state.cropRect){const r=state.cropRect,x=r.x*canvas.width,y=r.y*canvas.height,w=r.w*canvas.width,h=r.h*canvas.height;if(w>0&&h>0){ctx.fillStyle='rgba(0,0,0,.52)';ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);ctx.rect(x,y,w,h);ctx.fill('evenodd');ctx.strokeStyle='#38bdf8';ctx.lineWidth=Math.max(3,canvas.width/500);ctx.strokeRect(x,y,w,h);}}
  }
  function bindCropCanvas(canvas) {
    canvas.onpointerdown=e=>{if(!state.cropImage)return;const pt=cropPoint(e,canvas);state.cropStart=pt;state.cropRect={x:pt.x/canvas.width,y:pt.y/canvas.height,w:0,h:0};canvas.setPointerCapture(e.pointerId);drawCropCanvas();};
    canvas.onpointermove=e=>{if(!state.cropStart)return;const pt=cropPoint(e,canvas),a=state.cropStart;const x=Math.min(a.x,pt.x),y=Math.min(a.y,pt.y),w=Math.abs(pt.x-a.x),h=Math.abs(pt.y-a.y);state.cropRect={x:x/canvas.width,y:y/canvas.height,w:w/canvas.width,h:h/canvas.height};drawCropCanvas();};
    canvas.onpointerup=()=>{state.cropStart=null;};canvas.onpointercancel=()=>{state.cropStart=null;};
  }
  function openPendingCrop(id) {
    const p=state.pending.find(x=>x.id===id);if(!p)return;
    state.cropTargetType='pending';state.cropPhotoId=null;state.cropPendingId=id;state.cropRect=p.cropRect||null;state.cropStart=null;
    const modal=$('mc2-crop-modal'),canvas=$('mc2-crop-canvas'),img=new Image();
    img.onload=()=>{state.cropImage=img;canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;drawCropCanvas();modal.hidden=false;};
    img.onerror=()=>notify('Не удалось открыть фото',true);img.src=p.dataUrl;bindCropCanvas(canvas);
  }
  async function savePendingCrop() {
    const r=state.cropRect,canvas=$('mc2-crop-canvas');
    if(!r||!canvas||r.w*canvas.width<24||r.h*canvas.height<24){notify('Выдели область побольше',true);return;}
    const x=Math.round(r.x*canvas.width),y=Math.round(r.y*canvas.height),w=Math.round(r.w*canvas.width),h=Math.round(r.h*canvas.height);
    const out=document.createElement('canvas');out.width=w;out.height=h;out.getContext('2d').drawImage(state.cropImage,x,y,w,h,0,0,w,h);
    const crop=out.toDataURL('image/jpeg',.92);
    if(state.cropTargetType==='saved') {
      const photo=await Storage.getPhoto(state.cropPhotoId);if(!photo){notify('Фото не найдено',true);return;}
      photo.ocrDataUrl=crop;photo.cropRect={...r};photo.updatedAt=new Date().toISOString();await Storage.savePhoto(photo);
      $('mc2-crop-modal').hidden=true;closeCrop();await renderPhotos(state.editId);notify('Фрагмент OCR обновлён. Оригинал не изменён.');return;
    }
    const p=state.pending.find(x=>x.id===state.cropPendingId);if(!p){notify('Фото в очереди не найдено',true);return;}
    p.ocrDataUrl=crop;p.cropRect={...r};p.ocrStatus='pending';p.ocrResult=null;p.ocrError='';p.nextRetryAt=null;
    await Storage.savePendingPhoto(p);$('mc2-crop-modal').hidden=true;closeCrop();await reload();renderQueue();notify('Фрагмент сохранён отдельно от оригинала');
  }
  async function resetPendingCrop() {
    if(state.cropTargetType==='saved') {
      const photo=await Storage.getPhoto(state.cropPhotoId);if(!photo)return;
      photo.ocrDataUrl=null;photo.cropRect=null;photo.updatedAt=new Date().toISOString();await Storage.savePhoto(photo);
      state.cropRect=null;drawCropCanvas();await renderPhotos(state.editId);notify('Фрагмент удалён. OCR снова будет использовать оригинал.');return;
    }
    const p=state.pending.find(x=>x.id===state.cropPendingId);if(!p)return;
    p.ocrDataUrl=null;p.cropRect=null;p.ocrStatus='pending';p.ocrResult=null;p.ocrError='';p.nextRetryAt=null;
    await Storage.savePendingPhoto(p);state.cropRect=null;drawCropCanvas();notify('OCR снова будет использовать оригинал');
  }
  function closeCrop() {$('mc2-crop-modal').hidden=true;state.cropImage=null;state.cropRect=null;state.cropStart=null;state.cropPendingId=null;state.cropPhotoId=null;state.cropTargetType='pending';}
  function renderQueue() {
    $('mc2-main').innerHTML='<button class="mc2-back" data-action="home">← Главная</button><h2>Фотографии</h2><p class="mc2-muted">Снимки уже сохранены на этом устройстве. Ошибка распознавания не удаляет фото.</p><div class="mc2-queue-list">'+(state.pending.length?state.pending.map(p=>'<article class="mc2-queue-item"><div class="mc2-queue-images"><img src="'+p.dataUrl+'" alt="Ожидающее фото">'+(p.ocrDataUrl?'<img class="mc2-queue-crop" src="'+p.ocrDataUrl+'" alt="Фрагмент OCR">':'')+'</div><div><b>'+esc(p.fileName||'Фото счётчика')+'</b><small>'+esc(p.date||'Дата не указана')+' · '+esc(p.ocrStatus||'Ожидает')+'</small><label>Тип счётчика<select data-pending-type="'+esc(p.id)+'">'+activeTypes().map(t=>'<option value="'+t+'" '+(p.meterType===t?'selected':'')+'>'+TITLES[t]+'</option>').join('')+'</select></label>'+(p.ocrError?'<small class="mc2-error">'+esc(p.ocrError)+'</small>':'')+(p.ocrResult&&p.ocrResult.value!=null?'<button data-use-ocr="'+esc(p.id)+'" class="mc2-link">Использовать '+esc(p.ocrResult.value)+'</button>':'<button data-retry-ocr="'+esc(p.id)+'" class="mc2-link">Повторить распознавание</button>')+'<button data-use-photo="'+esc(p.id)+'" class="mc2-link">Внести вручную с этим фото</button><button data-remove-pending="'+esc(p.id)+'" class="mc2-link mc2-error">Удалить фото</button></div></article>').join(''):'<div class="mc2-empty">Очередь пуста. Фото, снятые без интернета, появятся здесь.</div>')+'</div>';
    $('mc2-main').querySelectorAll('[data-pending-type]').forEach(el=>el.onchange=async()=>{const p=state.pending.find(x=>x.id===el.dataset.pendingType);if(p){p.meterType=el.value;p.ocrStatus='pending';p.ocrResult=null;await Storage.savePendingPhoto(p);}});
    $('mc2-main').querySelectorAll('[data-pending-date]').forEach(el=>el.onchange=async()=>{const p=state.pending.find(x=>x.id===el.dataset.pendingDate);if(p){p.date=el.value;p.month=el.value.slice(0,7);await Storage.savePendingPhoto(p);}});
  }
  async function retryOcr(id) {
    const p=state.pending.find(x=>x.id===id); if(!p)return;
    if(!navigator.onLine){notify('Для OCR нужно подключение к интернету',true);return;}
    if(!state.settings.gasUrl||!state.settings.aiConsent){notify('OCR не настроен. Фото сохранено — можно ввести показание вручную.',true);return;}
    p.ocrStatus='processing';p.retryCount=n(p.retryCount)+1;p.lastOcrAttemptAt=new Date().toISOString();await Storage.savePendingPhoto(p);renderQueue();
    try {const rows=state.readings.filter(r=>r.meterType===p.meterType).sort((a,b)=>String(b.date).localeCompare(String(a.date)));const prev=rows[0]?rows[0].currentValue:meter(p.meterType).initialReading;const result=await Recognition.recognize(p.ocrDataUrl||p.dataUrl,p.meterType,state.settings,prev);const value=Number(String(result.value||'').replace(',','.'));p.ocrResult={value:Number.isFinite(value)?value:null,confidence:result.confidence};p.ocrStatus=Number.isFinite(value)?'needs-review':'failed';p.ocrError=Number.isFinite(value)?'':'Не удалось получить число';p.nextRetryAt=Number.isFinite(value)?null:Date.now()+Math.min(3600000,60000*Math.pow(2,Math.min(p.retryCount-1,6)));}catch(e){p.ocrStatus='failed';p.ocrError=e.message||String(e);p.nextRetryAt=Date.now()+Math.min(3600000,60000*Math.pow(2,Math.min(p.retryCount-1,6)));}await Storage.savePendingPhoto(p);await reload();renderQueue();
  }
  function usePhoto(id,value) {const p=state.pending.find(x=>x.id===id);if(!p)return;state.selectedType=p.meterType;state.selectedPendingId=p.id;state.editId=null;navigate('add');const f=$('mc2-reading-form');if(f){f.type.value=p.meterType;f.date.value=p.date||dateNow();f.value.value=value==null?'':value;}}
  function useOcr(id) {const p=state.pending.find(x=>x.id===id);if(!p||!p.ocrResult||p.ocrResult.value==null)return;usePhoto(id,p.ocrResult.value);}
  function renderSettings() {
    $('mc2-main').innerHTML='<h2>Настройки</h2><section class="mc2-settings-card"><h3>Счётчики и тарифы</h3>'+TYPES.map(t=>'<div class="mc2-setting-meter"><label class="mc2-meter-enable"><input type="checkbox" data-meter-active="'+t+'" '+(activeTypes().includes(t)?'checked':'')+'> Включён</label><b>'+ICONS[t]+' '+TITLES[t]+'</b><label>Название<input type="text" data-meter-name="'+t+'" value="'+esc(meter(t).name||TITLES[t])+'"></label><label>Дата начального показания<input type="date" data-initial-date="'+t+'" value="'+esc(meter(t).initialDate||'')+'" '+(state.readings.some(r=>r.meterType===t)?'disabled':'')+'></label><label>Начальное показание<input type="number" step="0.001" min="0" data-initial="'+t+'" value="'+esc(meter(t).initialReading)+'"></label><label>Тариф по умолчанию ('+esc(state.settings.currency||'₴')+')<input type="number" step="0.01" min="0" data-tariff="'+t+'" value="'+esc(meter(t).tariff)+'"></label></div>').join('')+'<button class="mc2-primary" data-action="save-meter-settings">Сохранить настройки счётчиков</button></section><section class="mc2-settings-card"><h3>История тарифов</h3><p>Для изменения тарифа с определённой даты добавь запись ниже. История имеет приоритет над тарифом по умолчанию.</p><label>Счётчик<select id="mc2-tariff-type">'+activeTypes().map(t=>'<option value="'+t+'">'+TITLES[t]+'</option>').join('')+'</select></label><label>Новый тариф<input id="mc2-tariff-value" type="number" min="0" step="0.01"></label><label>Действует с<input id="mc2-tariff-date" type="date" value="'+dateNow()+'"></label><button class="mc2-secondary" data-action="add-tariff">Добавить тариф</button><div class="mc2-tariffs">'+state.tariffs.slice().sort((a,b)=>String(b.startDate).localeCompare(String(a.startDate))).map(t=>'<div>'+TITLES[t.meterType]+' · с '+esc(t.startDate)+' · '+esc(t.tariff)+' <span>('+esc(state.settings.currency||'₴')+')</span></div>').join('')+'</div></section><section class="mc2-settings-card"><h3>Проверка и перенос старых данных</h3><p>Состояние: '+(state.migration&&state.migration.completed?'проверка завершена, контрольная копия сохранена':'проверка ещё не завершена')+' · показаний '+(state.migration?state.migration.readings:state.readings.length)+' · фото '+(state.migration?state.migration.photos:'—')+'</p><p>'+(state.migration&&state.migration.warnings.length?('Предупреждений: '+state.migration.warnings.length):'Ошибок связей не обнаружено')+'</p><button class="mc2-secondary" data-action="migration-backup">Скачать контрольную копию до v2</button></section><section class="mc2-settings-card"><h3>Резервная копия</h3><p>Полная копия включает квартиры, показания, фото, очередь и настройки. Импорт можно объединить с локальными данными или полностью заменить ими текущую базу.</p><button class="mc2-secondary" data-action="backup-basic">Обычная копия (без фото)</button><button class="mc2-secondary" data-action="backup">Полная копия (с фото)</button><button class="mc2-secondary" data-action="pre-restore-backup">Скачать копию до последнего восстановления</button><label class="mc2-file-label">Объединить данные из JSON<input id="mc2-restore" type="file" accept="application/json,.json"></label><label class="mc2-file-label">Полностью заменить данные из JSON<input id="mc2-restore-replace" type="file" accept="application/json,.json"></label></section><section class="mc2-settings-card"><h3>Напоминания</h3><label><input id="mc2-reminder-enabled" type="checkbox" '+(state.settings.reminderEnabled?'checked':'')+'> Напоминать о показаниях</label><label>День месяца<input id="mc2-reminder-day" type="number" min="1" max="31" value="'+esc(state.settings.reminderDay||1)+'" '+(state.settings.reminderEnabled?'':'disabled')+'></label><button class="mc2-secondary" data-action="save-reminder">Сохранить напоминание</button><p>Напоминание появится при открытии приложения в выбранный день или позже. Можно отключить в любой момент.</p></section><section class="mc2-settings-card"><h3>Дополнительно</h3><p>Локальные данные хранятся на этом устройстве. Очистка данных сайта или браузера может удалить их. Регулярно сохраняйте резервную копию.</p><details><summary>Технические настройки OCR и синхронизации</summary><label>Google Apps Script URL<input id="mc2-gas-url" type="url" value="'+esc(state.settings.gasUrl||'')+'"></label><label><input id="mc2-ai-consent" type="checkbox" '+(state.settings.aiConsent?'checked':'')+'> Разрешить отправку фото на OCR-сервер</label><button class="mc2-secondary" data-action="save-advanced">Сохранить</button></details></section>';
    const aptRows=state.apartments.map(a=>'<div class="mc2-apartment-row"><span><b>'+esc(a.name||('Квартира '+a.number))+'</b><small>'+esc(a.number||'')+(a.archivedAt?' · архив':'')+'</small></span>'+(a.archivedAt?'<button class="mc2-link" data-restore-apartment="'+esc(a.id)+'">Восстановить</button>':'<button class="mc2-link" data-switch-apartment="'+esc(a.id)+'">Открыть</button>'+(state.apartments.filter(x=>!x.archivedAt).length>1?'<button class="mc2-link mc2-error" data-archive-apartment="'+esc(a.id)+'">В архив</button>':''))+'</div>').join('');
    $('mc2-main').insertAdjacentHTML('afterbegin','<section class="mc2-settings-card"><h3>Квартиры</h3>'+aptRows+'<label>Номер новой квартиры<input id="mc2-new-apt-number" type="text" placeholder="Например, 12"></label><label>Название (необязательно)<input id="mc2-new-apt-name" type="text" placeholder="Дом, квартира"></label><button class="mc2-secondary" data-action="create-apartment">＋ Добавить квартиру</button></section>');
    $('mc2-restore').onchange=restoreBackup;
    $('mc2-restore-replace').onchange=restoreBackup;
    $('mc2-reminder-enabled').onchange=()=>{$('mc2-reminder-day').disabled=!$('mc2-reminder-enabled').checked;};
  }
  async function createApartment() {
    const number=$('mc2-new-apt-number').value.trim(),name=$('mc2-new-apt-name').value.trim();
    if(!number){notify('Укажи номер квартиры',true);return;}
    if(state.apartments.some(a=>String(a.number).toLowerCase()===number.toLowerCase())){notify('Такая квартира уже есть',true);return;}
    const id=uid('apt'),meters=JSON.parse(JSON.stringify(Storage.DEFAULT_METERS));
    state.apartments.push({id,number,name:name||('Квартира '+number),meterTypes:TYPES.slice(),meters,tariffHistory:[],createdAt:new Date().toISOString()});
    await Storage.saveApartments(state.apartments);await Storage.setActiveApartmentId(id);await reload();renderSettings();notify('Квартира добавлена');
  }
  async function archiveApartment(id) {
    const a=state.apartments.find(x=>x.id===id);if(!a||a.archivedAt)return;
    if(state.apartments.filter(x=>!x.archivedAt).length<=1){notify('Нельзя архивировать последнюю квартиру',true);return;}
    if(!confirm('Архивировать квартиру? Показания и фотографии сохранятся.'))return;
    a.archivedAt=new Date().toISOString();await Storage.saveApartments(state.apartments);
    if(state.apartmentId===id){const next=state.apartments.find(x=>!x.archivedAt);await Storage.setActiveApartmentId(next.id);}
    await reload();renderSettings();notify('Квартира архивирована');
  }
  async function restoreApartment(id) {
    const a=state.apartments.find(x=>x.id===id);if(!a||!a.archivedAt)return;
    if(state.apartments.some(x=>x.id!==id&&!x.archivedAt&&String(x.number).toLowerCase()===String(a.number).toLowerCase())){notify('Квартира с таким номером уже существует',true);return;}
    delete a.archivedAt;await Storage.saveApartments(state.apartments);await reload();renderSettings();notify('Квартира восстановлена');
  }
  async function saveReminder() {
    const enabled=$('mc2-reminder-enabled').checked,day=Number($('mc2-reminder-day').value);
    if(enabled&&(!Number.isInteger(day)||day<1||day>31)){notify('Укажи день месяца от 1 до 31',true);return;}
    state.settings.reminderEnabled=enabled;state.settings.reminderDay=enabled?day:1;
    if(!enabled)state.settings.lastReminderMonth='';
    await Storage.saveSettings(state.settings);notify(enabled?'Напоминание сохранено':'Напоминания отключены');
  }
  async function checkReminder() {
    if(!state.settings.reminderEnabled)return;
    const day=Number(state.settings.reminderDay||1),today=new Date(),month=monthNow(today);
    if(today.getDate()>=day&&state.settings.lastReminderMonth!==month){
      state.settings.lastReminderMonth=month;await Storage.saveSettings(state.settings);notify('Пора внести показания счётчиков');
    }
  }
  async function saveMeterSettings() {
    const selected=[];
    for(const t of TYPES){const active=$('mc2-main').querySelector('[data-meter-active="'+t+'"]').checked;const name=$('mc2-main').querySelector('[data-meter-name="'+t+'"]').value.trim()||TITLES[t];const initialDate=$('mc2-main').querySelector('[data-initial-date="'+t+'"]').value;const init=$('mc2-main').querySelector('[data-initial="'+t+'"]'),tar=$('mc2-main').querySelector('[data-tariff="'+t+'"]');const iv=Number(init.value),tv=Number(tar.value);if(!Number.isFinite(iv)||iv<0||!Number.isFinite(tv)||tv<0|| (initialDate&&!/^\d{4}-\d{2}-\d{2}$/.test(initialDate))){notify('Проверь дату, тариф и начальное показание',true);return;}state.meters[t]={...meter(t),name,initialDate,initialReading:iv,tariff:tv};if(active)selected.push(t);}
    if(!selected.length){notify('Оставь хотя бы один счётчик',true);return;}
    apt().meterTypes=selected;
    await persistApartment();for(const t of TYPES)await recalculateChain(t);notify('Настройки сохранены');await reload();renderSettings();
  }
  async function addTariff() {const type=$('mc2-tariff-type').value,date=$('mc2-tariff-date').value,value=Number($('mc2-tariff-value').value);if(!date||!Number.isFinite(value)||value<0){notify('Проверь тариф и дату',true);return;}if(state.tariffs.some(t=>t.meterType===type&&t.startDate===date)){notify('На эту дату тариф уже задан',true);return;}state.tariffs.push({id:uid('tariff'),meterType:type,startDate:date,tariff:value,endDate:''});state.tariffs.sort((a,b)=>String(a.startDate).localeCompare(String(b.startDate)));await persistApartment();await recalculateChain(type);notify('Тариф добавлен');await reload();renderSettings();}
  async function downloadPreRestoreSnapshot() {
    const snapshot=await Storage.getSnapshot('meter-control-pre-restore-latest');
    if(!snapshot||!snapshot.backup){notify('Контрольная копия до восстановления не найдена',true);return;}
    const blob=new Blob([JSON.stringify(snapshot.backup,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='meter-control-pre-restore-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);notify('Контрольная копия подготовлена');
  }
  async function downloadMigrationSnapshot() {
    const snapshot=await Storage.getSnapshot('meter-control-v2-migration');
    if(!snapshot||!snapshot.backup){notify('Контрольная копия ещё не создана',true);return;}
    const blob=new Blob([JSON.stringify(snapshot.backup,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='meter-control-pre-v2-migration.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);notify('Контрольная копия подготовлена');
  }
  async function backup(full=true) {const data=full?await Storage.exportAll():await Storage.exportBasic();const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='meter-control-'+(full?'full':'basic')+'-backup-'+dateNow()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);notify(full?'Полная копия подготовлена':'Обычная копия подготовлена');}
  async function restoreBackup(e) {const file=e.target.files&&e.target.files[0];if(!file)return;const replace=e.target.id==='mc2-restore-replace';try{const data=JSON.parse(await file.text());const preview=await Storage.inspectBackup(data);const mode=replace?'ПОЛНОСТЬЮ заменить текущие данные':'объединить данные с локальными';const warning=replace?' Текущая база будет заменена. Перед этим внутри IndexedDB создаётся контрольная копия с возможностью автоматического отката.'+(preview.photosCount===0&&preview.pendingPhotosCount===0?' В файле нет фото и очереди: они будут удалены при полной замене.':''):' Локальные записи, которых нет в файле, сохранятся.';if(!confirm('В резервной копии: '+preview.newCount+' новых записей, '+preview.updateCount+' совпадающих записей, '+preview.photosCount+' фото. Выбрано: '+mode+'.'+warning+' Скачать дополнительную копию текущих данных?'))return;await backup();if(replace)await Storage.replaceAll(data);else await Storage.importAll(data);await reload();notify(replace?'Данные полностью восстановлены':'Данные объединены с резервной копией');navigate('home');}catch(err){notify('Не удалось восстановить: '+(err.message||err),true);}finally{e.target.value='';}}
  async function deleteReading(id) {const r=state.readings.find(x=>x.id===id);if(!r||!confirm('Удалить показание?'))return;await Storage.deleteReadingCascade(r);state.readings=state.readings.filter(x=>x.id!==id);await recalculateChain(r.meterType);await reload();notify('Запись удалена');navigate('history');}
  async function editReading(id) {state.editId=id;state.selectedPendingId=null;const r=state.readings.find(x=>x.id===id);state.selectedType=r?r.meterType:'electricity';navigate('add');}
  async function handleFiles(files) {
    const added=[];
    for(const file of Array.from(files||[])){if(!file.type.startsWith('image/'))continue;const dataUrl=await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(fr.result);fr.onerror=reject;fr.readAsDataURL(file);});const p={id:uid('pending'),apartmentId:state.apartmentId,meterType:state.selectedType,date:dateNow(),month:monthNow(),capturedAt:new Date().toISOString(),fileName:file.name||'meter-photo',dataUrl,ocrDataUrl:null,ocrStatus:'pending',ocrResult:null,ocrError:'',retryCount:0};p.hash=await Camera.computeHash(dataUrl);await Storage.savePendingPhoto(p);added.push(p.id);}
    await reload();notify('Фото сохранено на устройстве');navigate('queue');
    if(navigator.onLine&&state.settings.gasUrl&&state.settings.aiConsent){for(const id of added)await retryOcr(id);}
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-view],[data-action],[data-add],[data-detail],[data-crop-pending],[data-photo-rotate],[data-photo-crop],[data-use-photo],[data-use-ocr],[data-retry-ocr],[data-remove-pending],[data-edit-reading],[data-delete-reading],[data-photos]');
    if(!b)return;
    if(b.dataset.view){navigate(b.dataset.view);return;}
    if(b.dataset.add){state.selectedType=b.dataset.add;state.editId=null;state.selectedPendingId=null;navigate('add');return;}
    if(b.dataset.detail){state.editId=b.dataset.detail;navigate('detail');return;}
    if(b.dataset.cropPending){openPendingCrop(b.dataset.cropPending);return;}
    if(b.dataset.switchApartment){state.selectedPendingId=null;state.apartmentId=b.dataset.switchApartment;await Storage.setActiveApartmentId(state.apartmentId);await reload();renderSettings();return;}
    if(b.dataset.archiveApartment){await archiveApartment(b.dataset.archiveApartment);return;}
    if(b.dataset.restoreApartment){await restoreApartment(b.dataset.restoreApartment);return;}
    if(b.dataset.usePhoto){usePhoto(b.dataset.usePhoto,null);return;}
    if(b.dataset.useOcr){useOcr(b.dataset.useOcr);return;}
    if(b.dataset.retryOcr){await retryOcr(b.dataset.retryOcr);return;}
    if(b.dataset.removePending){const p=state.pending.find(x=>x.id===b.dataset.removePending);if(p&&confirm('Удалить это фото из очереди?')){await Storage.deletePendingPhoto(p.id);await reload();renderQueue();}return;}
    if(b.dataset.editReading){await editReading(b.dataset.editReading);return;}
    if(b.dataset.deleteReading){await deleteReading(b.dataset.deleteReading);return;}
    if(b.dataset.photos){await renderPhotos(b.dataset.photos);return;}
    if(b.dataset.photoRotate){await rotateSavedPhoto(b.dataset.photoRotate);return;}
    if(b.dataset.photoCrop){await openSavedPhotoCrop(b.dataset.photoCrop);return;}
    const action=b.dataset.action;
    if(action==='home'||action==='history'){state.editId=null;state.selectedPendingId=null;navigate(action==='home'?'home':'history');}
    else if(action==='queue')navigate('queue');
    else if(action==='camera')$('mc2-camera').click();
    else if(action==='gallery')$('mc2-gallery').click();
    else if(action==='save-meter-settings')await saveMeterSettings();
    else if(action==='save-reminder')await saveReminder();
    else if(action==='create-apartment')await createApartment();
    else if(action==='add-tariff')await addTariff();
    else if(action==='backup')await backup(true);
    else if(action==='backup-basic')await backup(false);
    else if(action==='migration-backup')await downloadMigrationSnapshot();
    else if(action==='pre-restore-backup')await downloadPreRestoreSnapshot();
    else if(action==='save-crop')await savePendingCrop();
    else if(action==='reset-crop')await resetPendingCrop();
    else if(action==='close-crop')closeCrop();
    else if(action==='edit-reading')await editReading(b.dataset.id);
    else if(action==='delete-reading')await deleteReading(b.dataset.id);
    else if(action==='photos')await renderPhotos(b.dataset.id);
    else if(action==='save-advanced'){state.settings.gasUrl=$('mc2-gas-url').value.trim();state.settings.aiConsent=$('mc2-ai-consent').checked;await Storage.saveSettings(state.settings);notify('Настройки сохранены');}
  });
  $('mc2-apartment')?.addEventListener('change',async e=>{state.apartmentId=e.target.value;await Storage.setActiveApartmentId(state.apartmentId);state.editId=null;await reload();render();});
  document.addEventListener('change',e=>{if(e.target.id==='mc2-camera'||e.target.id==='mc2-gallery'){handleFiles(e.target.files).catch(err=>notify(err.message||String(err),true));e.target.value='';}});
  async function resumePendingQueue() {
    if(!navigator.onLine||!state.settings.gasUrl||!state.settings.aiConsent)return;
    for(const p of state.pending.slice()) {
      if(p.ocrStatus==='processing'){p.ocrStatus='pending';await Storage.savePendingPhoto(p);}
      if((p.ocrStatus==='pending'||p.ocrStatus==='failed')&&(!p.nextRetryAt||Number(p.nextRetryAt)<=Date.now())) await retryOcr(p.id);
    }
  }
  async function init() {
    try { await Storage.openDB(); state.migration=await Storage.runV2Migration(); await reload(); root(); render(); await checkReminder(); await resumePendingQueue(); }
    catch(e){console.error('Meter Control v2 init failed',e);const box=document.createElement('div');box.className='mc2-fatal';box.textContent='Не удалось безопасно открыть данные Meter Control. Исходные записи не очищены. Проверь доступное место в хранилище и повтори запуск. Причина: '+(e.message||e);const retry=document.createElement('button');retry.className='mc2-secondary';retry.textContent='Повторить запуск';retry.onclick=()=>location.reload();box.appendChild(document.createElement('br'));box.appendChild(retry);document.body.appendChild(box);}
  }
  window.addEventListener('online',()=>{reload().then(resumePendingQueue).catch(e=>console.warn(e));});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reload().then(checkReminder).then(resumePendingQueue).catch(e=>console.warn(e));});
  document.addEventListener('DOMContentLoaded',init);
})();