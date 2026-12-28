import { isArchivedSalida, salidaFinalizada, ocultarInscripcionRealizada } from './utils.js?v=3.3.2';
import { refreshArchiveViews } from './admin.js?v=recaudo-simple';
import { historial, olvidar, mostrarMisInscripciones } from './dispositivo.js?v=3.3.2';
// ============================================================================
// CONTROLADOR PRINCIPAL, ENRUTADOR HASH Y SINCRONIZACIÓN REALTIME
// ============================================================================

import { isSupabaseConfigured, PE32_WORKER_URL } from './config.js?v=3.3.2';
import { supabase, fetchPublicData, subscribeRealtime } from './supabase.js?v=3.3.2';
import { renderBrandSVG } from './utils.js?v=3.3.2';
import { renderPublicSalidas } from './salidas.js?v=3.3.2';
import {
  initInscripcionModule,
  resetInscripcionFlow,
  syncInscripcionView
} from './inscripciones.js?v=fichas-confetti-1';
import {
  checkAdminSession,
  initAdminModule,
  loadAdminData
} from './admin.js?v=recaudo-simple';

const appState = {
  config: {
    nombre_comunidad: 'Pequeños Exploradores',
    whatsapp_admin: '',
    correo_contacto: '',
    qr_nequi_url: '',
    logo_url: ''
  },
  salidas: [],
  cuposMap: new Map(),
  selectedSalidaId: null,
  adminUser: null
};

const VALID_ROUTES = ['inicio', 'salidas', 'inscripcion', 'admin'];

async function bootstrap() {
  try {
    initInscripcionModule(appState, refreshAllData);
    initAdminModule(appState, refreshAllData, showGlobalBanner);

    window.addEventListener('hashchange', () => navigateToCurrentHash());

    if (!isSupabaseConfigured()) {
      showGlobalBanner(
        'Configuración pendiente: abre js/config.js y agrega tu SUPABASE_URL y SUPABASE_ANON_KEY.',
        'error',
        false
      );
      const loadingEl = document.getElementById('salidas-loading');
      const emptyEl = document.getElementById('salidas-empty');
      if (loadingEl) loadingEl.classList.add('hidden');
      if (emptyEl) emptyEl.classList.remove('hidden');
      renderBrandSlots();
      navigateToCurrentHash();
      return;
    }

    if (PE32_WORKER_URL) void fetch(PE32_WORKER_URL+'/visita',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer'}).catch(()=>{});
    await refreshAllData();
    await checkAdminSession(appState, refreshAllData, showGlobalBanner);

    let refreshTimer;
    subscribeRealtime(() => {
      clearTimeout(refreshTimer);
      refreshTimer=setTimeout(()=>void refreshAllData(),750);
    });

    navigateToCurrentHash();
  } catch (err) {
    console.error("Error al iniciar la aplicación:", err);
    showGlobalBanner('No se pudo iniciar la página. Recarga e inténtalo de nuevo.', 'error');
  }
}

function renderBrandSlots() {
  try {
    const brandHtml = renderBrandSVG(appState.config?.logo_url);
    
    const headerSlot = document.getElementById('brand-logo-slot');
    const heroSlot = document.getElementById('hero-logo-slot');

    if (headerSlot) headerSlot.innerHTML = brandHtml;
    if (heroSlot) heroSlot.innerHTML = brandHtml;
  } catch (e) {
    console.error("Error renderizando logotipo:", e);
  }
}

async function refreshAllData() {
  try {
    const data = await fetchPublicData({fresh:!!appState.adminUser});
    appState.config = data.config || appState.config;
    appState.salidas = data.salidas || [];
    appState.cuposMap = data.cuposMap || new Map();

    renderBrandSlots();

    const nombre = appState.config.nombre_comunidad || 'Pequeños Exploradores';
    const headerNameEl = document.getElementById('header-community-name');
    const footerNameEl = document.getElementById('footer-community-name');
    
    if (headerNameEl) headerNameEl.textContent = nombre;
    if (footerNameEl) footerNameEl.textContent = nombre;

    const contactoParts = [];
    if (appState.config.whatsapp_admin) contactoParts.push(`WhatsApp: +${appState.config.whatsapp_admin}`);
    if (appState.config.correo_contacto) contactoParts.push(appState.config.correo_contacto);
    
    const footerContactEl = document.getElementById('footer-contact-info');
    if (footerContactEl) footerContactEl.textContent = contactoParts.join(' · ');

    try { appState.misInscripciones = await historial(); document.getElementById('pe-historial-aviso').textContent = ''; }
    catch { appState.misInscripciones = []; document.getElementById('pe-historial-aviso').textContent = 'No se pudo consultar tu historial.'; }
    document.getElementById('pe-olvidar').onclick = async () => { try { await olvidar(); await refreshAllData(); } catch { alert('No se pudo olvidar el dispositivo. Intenta nuevamente.'); } };
    mostrarMisInscripciones(appState, refreshAllData);
    renderPublicSalidas(appState, (salidaId) => {
      resetInscripcionFlow(appState, salidaId);
      window.location.hash = '#inscripcion';
    });

    syncInscripcionView(appState);
    archiveSignature = getArchiveSignature();
    if (appState.adminUser) {
      await loadAdminData(appState, refreshAllData, showGlobalBanner);
    }
  } catch (err) {
    console.error("Error sincronizando datos:", err);
    showGlobalBanner('No se pudieron actualizar los datos. Revisa tu conexión e inténtalo de nuevo.', 'error');
  }
}

function navigateToCurrentHash() {
  const rawHash = window.location.hash.replace('#', '').split('?')[0];
  const route = VALID_ROUTES.includes(rawHash) ? rawHash : 'inicio';

  document.querySelectorAll('.view-section').forEach((sec) => sec.classList.add('hidden'));
  const targetView = document.getElementById(`view-${route}`);
  if (targetView) targetView.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === route);
  });

  if (route === 'inscripcion') {
    syncInscripcionView(appState);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let bannerTimeout = null;
function showGlobalBanner(message, type = 'info', autoHide = true) {
  const banner = document.getElementById('global-banner');
  if (!banner) return;
  
  banner.textContent = message;
  banner.className = `global-banner banner-${type}`;
  banner.classList.remove('hidden');

  if (bannerTimeout) clearTimeout(bannerTimeout);
  if (autoHide) {
    bannerTimeout = setTimeout(() => {
      banner.classList.add('hidden');
    }, 4500);
  }
}

let archiveSignature = '';
function getArchiveSignature() { return JSON.stringify([appState.salidas.map(s=>[s.id,isArchivedSalida(s),salidaFinalizada(s)]), (appState.misInscripciones||[]).map(i=>[i.id,ocultarInscripcionRealizada(i,appState.salidas.find(s=>s.id===i.salida_id))])]); }
function checkArchiveClock() {
 const next = getArchiveSignature();
 if(next===archiveSignature) return;
 archiveSignature=next;
 if (!document.querySelector('#pe-mis-lista input[type=file]')?.files?.length) mostrarMisInscripciones(appState,refreshAllData);
 renderPublicSalidas(appState, id=>{resetInscripcionFlow(appState,id); window.location.hash='#inscripcion';});
 // Avoid resetting an unrelated form in progress.
 if(appState.salidas.some(s=>s.id===appState.selectedSalidaId && isArchivedSalida(s))) syncInscripcionView(appState);
 refreshArchiveViews(appState,refreshAllData,showGlobalBanner);
}
setInterval(checkArchiveClock, 30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) checkArchiveClock();});
bootstrap();