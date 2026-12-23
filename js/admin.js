import { prepararCaptcha, tokenCaptcha, resetCaptcha } from './captcha.js?v=3.3.2';
import { isArchivedSalida } from './utils.js?v=3.3.2';
import { setSafeImage } from './utils.js?v=3.3.2';
// ============================================================================
// PANEL ADMINISTRATIVO CON GESTIÓN DE LOGOS, TALLERES Y PARTICIPANTES
// ============================================================================

import { supabase } from './supabase.js?v=3.3.2';
import {
  copyToClipboard,
  downloadCSV,
  escapeHTML,
  formatCOP,
  formatDateES
} from './utils.js?v=3.3.2';

let adminInscripciones = [];
let crmSelected = null;
let crmMobileDetail = false;

function acudientesAdicionales(i){return Array.isArray(i?.acudientes_adicionales)?i.acudientes_adicionales:[];}
function textoAcudientesAdicionales(i){return acudientesAdicionales(i).map(a=>[a.nombre,a.whatsapp,a.correo,...Object.entries(a.extra||{}).map(([k,v])=>`${k}: ${v}`)].filter(Boolean).join(' · ')).join(' | ');}
function htmlAcudientesAdicionales(i){return acudientesAdicionales(i).map(a=>`<div class="pe-guardian-card"><strong>${escapeHTML(a.nombre||'')}</strong>${a.whatsapp?`<div>WA: ${escapeHTML(a.whatsapp)}</div>`:''}${a.correo?`<small>${escapeHTML(a.correo)}</small>`:''}${Object.keys(a.extra||{}).length?`<details class="pe-ins-details"><summary>Datos adicionales</summary>${Object.entries(a.extra).map(([k,v])=>`<div><small>${escapeHTML(k)}: ${escapeHTML(v)}</small></div>`).join('')}</details>`:''}</div>`).join('');}
function adultosResponsables(insc){
  const principal={nombre: insc.acudiente_nombre || insc.nombre_acudiente, extra: insc.campos_extra};
  return [principal, ...acudientesAdicionales(insc)].flatMap(adulto=>{
    const nombre=String(adulto?.nombre ?? '').trim();
    if(!nombre || nombre.toLowerCase()==='sin acudiente') return [];
    return [{nombre, extra: adulto.extra || {}}];
  });
}
function totalPersonasInscripcion(salida, insc){
  const menores=Array.isArray(insc?.participantes)?insc.participantes.length:0;
  const adultos=salida?.incluir_acudientes_lista ? adultosResponsables(insc).length : 0;
  return menores + adultos;
}

// Lista de asistencia: si la salida lo indica, los adultos responsables se cuentan igual que los demás participantes.
function filasAcudientes(salida, insc) {
  if (!salida.incluir_acudientes_lista) return [];
  const campos = Array.isArray(salida.campos_acudiente) ? salida.campos_acudiente : [];
  return adultosResponsables(insc).map((adulto) => {
    const datos = adulto.extra || {};
    const extras = campos.filter(f => f.visible !== false && f.incluir_al_copiar !== false && Object.hasOwn(datos, f.label) && String(datos[f.label] ?? '').trim()).map(f => `${f.label}: ${datos[f.label]}`);
    const linea = [adulto.nombre, ...extras].join(', ');
    return {vistaCorta: linea, lineaCompleta: linea};
  });
}

let restoringSalida = false;
let editingArchived = false;
let historyActions = null;
async function deleteSalida(salida, refresh, notify) {
 if (!window.confirm('¿Eliminar definitivamente esta salida y todas sus inscripciones y comprobantes? Esta acción no se puede deshacer.')) return;
 try {
   const {error}=await supabase.rpc('pe_admin_eliminar_salida',{p_salida:salida.id});
   if(error) { notify('No se pudo eliminar la actividad. No se han aplicado cambios.', 'error'); return; }
 } catch (error) { notify('No se pudo confirmar la eliminación. Actualiza la página y comprueba el estado.', 'error'); return; }
 notify('Actividad eliminada.', 'success'); await refresh();
}
async function archiveSalida(salida, refresh, notify) {
 if (!window.confirm('¿Archivar esta actividad y cerrar sus inscripciones? Se conservan los registros y pagos.')) return;
 const {error}=await supabase.from('salidas').update({archivada_manual:true,estado:'cerrada'}).eq('id',salida.id).select('id').single();
 if(error) { notify('No se pudo archivar. Comprueba la migración RC3.3.', 'error'); return; }
 notify('Actividad archivada.', 'success'); await refresh();
}

function isPastSalida(s) { return isArchivedSalida(s) && s.estado !== 'cancelada'; }
function renderHistory(state) {
  const container = document.getElementById('admin-history-list');
  if (!container) return;
  container.replaceChildren();
  if (!state?.adminUser) return;
  const past = state.salidas.filter(s => isPastSalida(s)).sort((a,b)=>b.fecha.localeCompare(a.fecha));
  if (!past.length) { container.textContent = 'No hay salidas pasadas.'; return; }
  for (const salida of past) {
    const details = document.createElement('details'); details.className = 'history-entry';
    const summary = document.createElement('summary');
    const name = document.createElement('strong'); name.textContent = salida.nombre;
    const date = document.createElement('span'); date.textContent = formatDateES(salida.fecha);
    summary.append(name,date); details.append(summary);
    details.addEventListener('toggle', () => {
      if (!details.open) { details.querySelector('.history-names')?.remove(); return; }
      if (!state.adminUser || details.querySelector('.history-names')) return;
      const body = document.createElement('div'); body.className = 'history-names';
      const names = adminInscripciones.filter(i=>i.salida_id===salida.id && i.estado==='confirmada').flatMap(i=>[
        ...(Array.isArray(i.participantes)?i.participantes:[]).map(p=>String(p?.nombre || '').trim()).filter(Boolean),
        ...filasAcudientes(salida,i).map(f=>f.vistaCorta)
      ]);
      const heading = document.createElement('p'); heading.textContent = `Participantes con inscripción confirmada (${names.length})`; body.append(heading);
      const list = document.createElement('ol');
      for (const n of names) { const li=document.createElement('li'); li.textContent=n; list.append(li); }
      if (names.length) body.append(list); else { const empty=document.createElement('p'); empty.textContent='No hay participantes confirmados.'; body.append(empty); }
      details.append(body);
    });
    const actions=document.createElement('div'); actions.className='history-actions';
    const add=(label,fn)=>{const b=document.createElement('button'); b.type='button'; b.className='btn btn-outline btn-sm'; b.textContent=label; b.addEventListener('click',fn); actions.append(b);};
    add('Editar',()=>openSalidaModal(salida));
    add('Restaurar al catálogo',()=>openSalidaModal(salida,true));
    add('Eliminar',()=>historyActions && deleteSalida(salida,...historyActions));
    details.append(actions);
    container.append(details);
  }
}

let modalCustomFields = [];
let adultFields = [];

const STATUS_NAMES = {
  pendiente_pago: 'Pendiente de pago',
  pago_por_verificar: 'Pago por verificar',
  confirmada: 'Confirmada',
  cancelada: 'Cancelada',
  reembolsada: 'Reembolsada'
};


export function initAdminModule(state, refreshAllData, notifyBanner) {
  historyActions = [refreshAllData, notifyBanner];
  document.getElementById('pe-recaudo-editar')?.addEventListener('click',async()=>{
    if(!state.adminUser)return;
    const usuario=state.adminUser, btn=document.getElementById('pe-recaudo-editar');
    const anterior=btn.dataset.total;
    const raw=document.getElementById('pe-recaudo-valor').value;
    if(anterior===undefined)return;
    btn.disabled=true;
    try{
      const {data,error}=await supabase.rpc('pe_recaudo_estado');
      if(error||!data||state.adminUser!==usuario||String(data.total)!==anterior)throw new Error();
      if(!/^\d{1,12}$/.test(raw.trim())){alert('Introduce un importe entero válido.');return;}
      const objetivo=Number(raw.trim());
      const motivo='Edición manual desde configuración';
      if(!confirm(`Cambiar recaudo de ${formatCOP(data.total)} a ${formatCOP(objetivo)}? Se conservará el historial original.`)||state.adminUser!==usuario)return;
      const result=await supabase.rpc('pe_recaudo_ajustar',{p_objetivo:objetivo,p_anterior:anterior,p_motivo:motivo.trim()});
      if(result.error)throw new Error();
      if(state.adminUser===usuario)notifyBanner('Ajuste de recaudo guardado.','success');
    }catch{if(state.adminUser===usuario)alert('No se pudo ajustar el recaudo. Actualiza y verifica la migración.');}
    finally{if(state.adminUser===usuario)await cargarEstadisticas(state,false);}
  });
  for(const el of [document.getElementById("pe-visitas-refresh"),document.querySelector('[data-tab="tab-estadisticas"]')])el?.addEventListener("click",()=>void cargarEstadisticas(state,true));
  let lastActivity=Date.now();let loggingOut=false;
  for(const evt of ['pointerdown','keydown','touchstart'])document.addEventListener(evt,()=>{if(state.adminUser)lastActivity=Date.now();},{passive:true});
  setInterval(async()=>{if(!state.adminUser){lastActivity=Date.now();return;}if(Date.now()-lastActivity>=1800000&&!loggingOut){loggingOut=true;state.adminUser=null;toggleAdminAuthUI(false);try{await supabase.auth.signOut({scope:'local'});}finally{location.reload();}}},15000);
  let checkingPermission=false;
  async function recheckPermission(){
    if(!state.adminUser || checkingPermission || loggingOut) return;
    checkingPermission=true;
    try { const {data,error}=await supabase.rpc('es_admin_seguro');
      if(!error && data!==true){loggingOut=true;state.adminUser=null;toggleAdminAuthUI(false);await supabase.auth.signOut({scope:'local'});location.reload();}
    } catch { /* Los permisos del servidor siguen siendo obligatorios. */ } finally {checkingPermission=false;}
  }
  setInterval(recheckPermission,120000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void recheckPermission();});
  const estado31=async()=>{const el=document.getElementById('pe-sec31-estado');if(!el||!state.adminUser)return;el.textContent='Consultando…';try{const {data,error}=await supabase.rpc('pe_sec31_estado');if(!state.adminUser)return;if(error||!data){el.textContent='Controles 3.1 no disponibles. Revisa la instalación SQL.';return;}el.textContent=[`Eliminación directa: ${data.delete_directo_bloqueado?'Bloqueada':'REVISAR'}`,`Inserción directa de inscripciones: ${data.insert_directo_bloqueado?'Bloqueada':'REVISAR'}`,`Políticas antiguas de QR: ${data.qr_politicas_antiguas_ausentes?'Retiradas':'REVISAR'}`,`Administradores autorizados: ${data.administradores}`].join('\n');}catch{if(state.adminUser)el.textContent='No se pudo consultar el estado.';}};
  document.getElementById('pe-sec-refresh')?.addEventListener('click',estado31);
  document.querySelector('[data-tab="tab-seguridad"]')?.addEventListener('click',estado31);
  const estado32=async()=>{const el=document.getElementById('pe-sec32-estado');if(!el||!state.adminUser)return;el.textContent='Consultando…';try{const {data,error}=await supabase.rpc('pe_sec32_estado');if(!state.adminUser)return;if(error||!data){el.textContent='Métricas 3.2 no disponibles.';return;}el.textContent=[`Intentos admitidos (10 min): ${data.admitidos_10min}`,`Pico admitido por minuto: ${data.pico_por_minuto}`,`Aviso: ${data.aviso}`,'Rechazos del Worker: consultar Cloudflare.'].join('\n');}catch{if(state.adminUser)el.textContent='No se pudo consultar el tráfico.';}};
  document.getElementById('pe-sec-refresh')?.addEventListener('click',estado32);
  document.querySelector('[data-tab="tab-seguridad"]')?.addEventListener('click',estado32);
  const metrics=async()=>{const el=document.getElementById('pe-sec-metricas');if(!state.adminUser||!el)return;el.textContent='Consultando…';const {data,error}=await supabase.rpc('pe_sec21_metricas');if(!state.adminUser){el.textContent='';return;}if(error){el.textContent='Métricas no disponibles. Revisa la migración.';return;}const mib=n=>(Number(n)/1048576).toFixed(2);const pct=Number(data.comprobantes_bytes)/104857600*100;el.textContent=`Base de datos: ${mib(data.base_bytes)} MiB\nComprobantes: ${mib(data.comprobantes_bytes)} / 100 MiB (${pct.toFixed(1)}%)\nInscripciones hoy: ${data.inscripciones_hoy} / 300\nIntentos admitidos últimas 24 h: ${data.intentos_registrados}\nPagos por verificar: ${data.pendientes}\nAlerta de comprobantes: ${pct>=95?'Crítica':pct>=85?'Alta':pct>=70?'Preventiva':'Normal'}`;};
  const estado30=async()=>{const el=document.getElementById('pe-sec30-estado');if(!el||!state.adminUser)return;el.textContent='Consultando controles…';const {data,error}=await supabase.rpc('pe_sec30_estado');if(!state.adminUser){el.textContent='';return;}if(error||!data){el.textContent='Estado 3.0 no disponible.';return;}el.textContent=`Acciones administrativas (24 h): ${data.acciones_admin_24h}\nEliminaciones de registros (24 h): ${data.eliminaciones_24h}\nRegistro directo bloqueado: ${data.registro_directo_bloqueado?'Sí':'REVISAR'}\nTrigger de cuota: ${data.cuota_activa?'Activo':'REVISAR'}\nTablas con RLS: ${data.rls_tablas}/${data.total_tablas}`;};
  document.getElementById('pe-sec-refresh')?.addEventListener('click',estado30);
  document.querySelector('[data-tab="tab-seguridad"]')?.addEventListener('click',estado30);
  document.getElementById('pe-sec-refresh')?.addEventListener('click',metrics);
  document.querySelector('[data-tab="tab-seguridad"]')?.addEventListener('click',metrics);

  const formLogin = document.getElementById('form-admin-login');
  formLogin?.addEventListener('focusin',()=>{void prepararCaptcha('admin').catch(()=>{});});
  formLogin?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('admin-login-error');
    const button = document.getElementById('btn-admin-login');
    errBox.classList.add('hidden'); button.disabled = true;
    try {
      const captchaToken=await tokenCaptcha('admin');
      if(!captchaToken){errBox.textContent='Completa la verificación de seguridad y vuelve a intentar.';errBox.classList.remove('hidden');return;}
      let result; try { result = await supabase.auth.signInWithPassword({options:{captchaToken},email: document.getElementById('admin-email').value.trim(), password: document.getElementById('admin-password').value}); } finally { void resetCaptcha('admin'); document.getElementById('admin-password').value=''; }
      if (result.error) throw result.error;
      await checkAdminSession(state, refreshAllData, notifyBanner);
      if (state.adminUser) lastActivity=Date.now();
      if (!state.adminUser) { await supabase.auth.signOut(); throw new Error('No autorizado'); }
      formLogin.reset();
    } catch { errBox.textContent = 'No fue posible iniciar sesión. Verifica tus credenciales y permisos.'; errBox.classList.remove('hidden'); }
    finally { button.disabled = false; }
  });
  document.getElementById('btn-admin-logout')?.addEventListener('click', async () => {
    const {error} = await supabase.auth.signOut();
    if (error) { notifyBanner('No se pudo cerrar la sesión.', 'error'); return; }
    location.reload();
  });
  supabase?.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') { state.adminUser = null; toggleAdminAuthUI(false); location.reload(); }
  });

  document.querySelectorAll('.admin-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-tab-panel').forEach((p) => p.classList.add('hidden'));
      tabBtn.classList.add('active');
      const targetPanel = document.getElementById(tabBtn.dataset.tab);
      if (targetPanel) targetPanel.classList.remove('hidden');
      if (tabBtn.dataset.tab === 'tab-historial') renderHistory(state);
      else document.getElementById('admin-history-list')?.replaceChildren();
    });
  });

  const btnNuevaSalida = document.getElementById('btn-nueva-salida');
  if (btnNuevaSalida) {
    btnNuevaSalida.addEventListener('click', () => {
      openSalidaModal(null);
    });
  }

  const btnCloseModal = document.getElementById('btn-close-modal-salida');
  if (btnCloseModal) btnCloseModal.addEventListener('click', closeSalidaModal);

  const btnCancelModal = document.getElementById('btn-cancel-modal-salida');
  if (btnCancelModal) btnCancelModal.addEventListener('click', closeSalidaModal);

  const incluirAdultos = document.getElementById('sal-incluir-acudientes-lista');
  const pedirAdultos = document.getElementById('sal-requiere-acudiente');
  incluirAdultos?.addEventListener('change', () => {
    if (incluirAdultos.checked && pedirAdultos) pedirAdultos.checked = true;
  });
  pedirAdultos?.addEventListener('change', () => {
    if (!pedirAdultos.checked && incluirAdultos) incluirAdultos.checked = false;
  });

  const salGratuita = document.getElementById('sal-gratuita');
  if (salGratuita) {
    salGratuita.addEventListener('change', (e) => {
      const precioInput = document.getElementById('sal-precio');
      if (!precioInput) return;
      if (e.target.checked) {
        precioInput.value = 0;
        precioInput.disabled = true;
      } else {
        precioInput.disabled = false;
        if (Number(precioInput.value) < 1000) precioInput.value = 1000;
      }
    });
  }

  document.querySelectorAll('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (chip.dataset.preset) addCustomFieldToModal(chip.dataset.preset);
    });
  });

  const btnAddCampo = document.getElementById('btn-agregar-campo-personalizado');
  if (btnAddCampo) {
    btnAddCampo.addEventListener('click', () => {
      const inp = document.getElementById('inp-nuevo-campo-nombre');
      if (inp && inp.value.trim()) {
        addCustomFieldToModal(inp.value.trim());
        inp.value = '';
      }
    });
  }

  document.getElementById('adult-field-add')?.addEventListener('click', () => {
    const input = document.getElementById('adult-field-name'); const label = input.value.trim();
    if (!label || adultFields.some(f => f.label.toLowerCase() === label.toLowerCase())) return;
    adultFields.push({label, visible:true, required:false, incluir_al_copiar:false}); input.value=''; renderAdultFields();
  });
  document.getElementById('btn-salida-prueba')?.addEventListener('click', fillTestSalida);
  const formModalSalida = document.getElementById('form-modal-salida');
  if (formModalSalida) {
    formModalSalida.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveSalidaFromModal(refreshAllData, notifyBanner);
    });
  }

  const filterSearch = document.getElementById('filter-inscripcion-search');
  if (filterSearch) {
    filterSearch.addEventListener('input', () => {
      renderAdminInscripcionesTable(state, refreshAllData, notifyBanner);
    });
  }

  const filterSalida = document.getElementById('filter-inscripcion-salida');
  if (filterSalida) {
    filterSalida.addEventListener('change', () => {
      renderAdminInscripcionesTable(state, refreshAllData, notifyBanner);
    });
  }

  const filterEstado = document.getElementById('filter-inscripcion-estado');
  if (filterEstado) {
    filterEstado.addEventListener('change', () => {
      renderAdminInscripcionesTable(state, refreshAllData, notifyBanner);
    });
  }

  const btnExport = document.getElementById('btn-export-csv');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      exportInscripcionesCSV(state);
    });
  }

  const formConfig = document.getElementById('form-admin-config');
  if (formConfig) {
    formConfig.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveCommunityConfig(refreshAllData, notifyBanner);
    });
  }

  const inpQr = document.getElementById('inp-qr-file');
  if (inpQr) {
    inpQr.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (file) await uploadNequiQRFile(file, refreshAllData, notifyBanner);
    });
  }

  const btnRemQr = document.getElementById('btn-remove-qr');
  if (btnRemQr) {
    btnRemQr.addEventListener('click', async () => {
      await supabase.from('configuracion').update({ qr_nequi_url: '' }).eq('id', 1);
      await refreshAllData();
      notifyBanner('Imagen de QR eliminada.', 'success');
    });
  }

  const inpLogo = document.getElementById('inp-logo-file');
  if (inpLogo) {
    inpLogo.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (file) await uploadLogoFile(file, refreshAllData, notifyBanner);
    });
  }

  const btnRemLogo = document.getElementById('btn-remove-logo');
  if (btnRemLogo) {
    btnRemLogo.addEventListener('click', async () => {
      await supabase.from('configuracion').update({ logo_url: '' }).eq('id', 1);
      await refreshAllData();
      notifyBanner('Logotipo superior restaurado.', 'success');
    });
  }
}

export async function checkAdminSession(state, refreshAllData, notifyBanner) {
  state.adminUser = null;
  toggleAdminAuthUI(false);
  if (!supabase) return;
  const {data, error} = await supabase.auth.getUser();
  if (error || !data.user) return;
  const permission = await supabase.rpc('es_admin_seguro');
  if (permission.error || permission.data !== true) return;
  state.adminUser = data.user;
  toggleAdminAuthUI(true, data.user.email);
  await loadAdminData(state, refreshAllData, notifyBanner);
}

function toggleAdminAuthUI(isAuthenticated, email = '') {
  const loginBox = document.getElementById('admin-login-box');
  const dashBox = document.getElementById('admin-dashboard-box');
  const navBadge = document.getElementById('nav-admin-badge');
  const emailUserEl = document.getElementById('admin-user-email');

  if (isAuthenticated) {
    if (loginBox) loginBox.classList.add('hidden');
    if (dashBox) dashBox.classList.remove('hidden');
    if (navBadge) navBadge.classList.remove('hidden');
    if (emailUserEl) emailUserEl.textContent = `Sesión activa: ${email}`;
  } else {
    document.getElementById('pe-sec-metricas')?.replaceChildren();
    document.getElementById('pe-sec30-estado')?.replaceChildren();
    document.getElementById('pe-sec31-estado')?.replaceChildren();
    document.getElementById('pe-sec32-estado')?.replaceChildren();
    document.getElementById('admin-salidas-list')?.replaceChildren();
    document.getElementById('pe-duplicados-admin')?.replaceChildren();
    document.getElementById('admin-user-email')?.replaceChildren();
    document.getElementById('admin-inscripciones-tbody')?.replaceChildren();
    const recaudoInput=document.getElementById('pe-recaudo-valor');
    const recaudoBtn=document.getElementById('pe-recaudo-editar');
    recaudoInput.value='';recaudoInput.disabled=true;recaudoBtn.disabled=true;delete recaudoBtn.dataset.total;
    adminInscripciones = [];
    crmSelected = null; crmMobileDetail = false;
    for(const id of ["pe-visitas-datos","pe-visitas-serie","kpi-recaudo"])document.getElementById(id)?.replaceChildren();
    document.getElementById('admin-history-list')?.replaceChildren();
    if (loginBox) loginBox.classList.remove('hidden');
    if (dashBox) dashBox.classList.add('hidden');
    if (navBadge) navBadge.classList.add('hidden');
  }
}

export async function loadAdminData(state, refreshAllData, notifyBanner) {
  if (!state.adminUser || !supabase) return;

  const data = [];
  for (let offset = 0; ; offset += 500) {
    const page = await supabase.from('inscripciones').select('*').order('created_at', {ascending:false}).order('id', {ascending:false}).range(offset, offset+499);
    if (page.error) { notifyBanner('Error cargando inscripciones.', 'error'); return; }
    if (!state.adminUser) return;
    data.push(...(page.data || []));
    if ((page.data || []).length < 500) break;
  }

  adminInscripciones = data || [];
  if (!document.getElementById('tab-historial')?.classList.contains('hidden')) renderHistory(state);

  const posibles = new Map();
  for (const i of adminInscripciones) { if(i.estado==='cancelada')continue; for(const p of i.participantes||[]){const k=JSON.stringify([i.salida_id,String(p.nombre||'').trim().toLowerCase().replace(/\s+/g,' ')]); const a=posibles.get(k)||[];a.push(i.codigo);posibles.set(k,a);} }
  let aviso=document.getElementById('pe-duplicados-admin'); const tabla=document.getElementById('admin-inscripciones-tbody')?.closest('.pe-crm-shell'); if(!aviso&&tabla){aviso=document.createElement('p');aviso.id='pe-duplicados-admin';tabla.before(aviso);} if(aviso)aviso.textContent='Posibles duplicados (revisar, no implica identidad): '+([...posibles.values()].filter(a=>a.length>1).map(a=>a.join(' / ')).join('; ')||'ninguno');
  renderAdminKPIs(state);
  renderAdminSalidasAndLists(state, refreshAllData, notifyBanner);
  populateSalidaFilter(state);
  renderAdminInscripcionesTable(state, refreshAllData, notifyBanner);
  populateConfigForm(state);
}

function renderAdminKPIs(state) {
  const abiertas = state.salidas.filter((s) => s.estado === 'abierta' && !isArchivedSalida(s)).length;
  const porVerificar = adminInscripciones.filter((i) => i.estado === 'pago_por_verificar').length;
  const pendientes = adminInscripciones.filter((i) => i.estado === 'pendiente_pago').length;
  const confirmadas = adminInscripciones.filter((i) => i.estado === 'confirmada' && state.salidas.some(s => s.id === i.salida_id && s.estado !== 'cancelada' && !isArchivedSalida(s)));


  const elSalidas = document.getElementById('kpi-salidas');
  const elPorVerificar = document.getElementById('kpi-por-verificar');
  const elPendientes = document.getElementById('kpi-pendientes');
  const elConfirmadas = document.getElementById('kpi-confirmadas');
  const elRecaudo = document.getElementById('kpi-recaudo');

  if (elSalidas) elSalidas.textContent = String(abiertas);
  if (elPorVerificar) elPorVerificar.textContent = String(porVerificar);
  if (elPendientes) elPendientes.textContent = String(pendientes);
  if (elConfirmadas) elConfirmadas.textContent = String(confirmadas.length);
  if (elRecaudo) elRecaudo.textContent = "—";
  void cargarEstadisticas(state,false);
}

function renderAdminSalidasAndLists(state, refreshAllData, notifyBanner) {
  const container = document.getElementById('admin-salidas-list');
  if (!container) return;

  const activeSalidas = state.salidas.filter(s => !isPastSalida(s));
  if (activeSalidas.length === 0) {
    container.innerHTML = `<div class="state-box"><p>No hay salidas vigentes. Consulta el historial para ver actividades realizadas. Haz clic en "+ Crear Nueva Salida".</p></div>`;
    return;
  }

  container.innerHTML = activeSalidas
    .map((salida) => {
      const inscDeSalida = adminInscripciones.filter(
        (i) => i.salida_id === salida.id && ['pendiente_pago', 'pago_por_verificar', 'confirmada'].includes(i.estado)
      );

      const cupoInfo = state.cuposMap.get(salida.id) || { reservados: 0, confirmados: 0 };
      const conteoLocal = inscDeSalida.reduce((acc, insc) => { const personas = totalPersonasInscripcion(salida, insc); acc.reservados += personas; if (insc.estado === 'confirmada') acc.confirmados += personas; return acc; }, { reservados: 0, confirmados: 0 });
      const cuposMostrados = salida.incluir_acudientes_lista ? conteoLocal : cupoInfo;
      const incluirEdad = salida.incluir_edad !== false;

      const filasParticipantes = [];
      inscDeSalida.forEach((insc) => {
        (insc.participantes || []).forEach((p) => {
          const pedazos = [p.nombre];

          if (incluirEdad && p.edad !== undefined && p.edad !== null && p.edad !== '') {
            pedazos.push(`${p.edad} años`);
          }

          const camposPersonalizados = salida.campos_personalizados || [];
          camposPersonalizados.forEach((c) => {
            if (c.incluir_al_copiar !== false && p.extra?.[c.label]) {
              pedazos.push(p.extra[c.label]);
            }
          });

          const lineaFormateada = pedazos.join(', ');

          filasParticipantes.push({
            vistaCorta: lineaFormateada,
            lineaCompleta: lineaFormateada
          });
        });

        filasParticipantes.push(...filasAcudientes(salida, insc));
      });

      const textoCopiar =
        filasParticipantes.length > 0
          ? filasParticipantes.map((item, idx) => `${idx + 1}. ${item.lineaCompleta}`).join('\n')
          : '';

      return `
        <div class="admin-salida-card">
          <div class="admin-salida-head">
            <div>
              <span class="badge-estado estado-${escapeHTML(salida.estado)}">${escapeHTML(salida.estado)}</span>
              <h3 style="margin:8px 0 4px;">${escapeHTML(salida.nombre)}</h3>
              <p class="form-hint">
                ${escapeHTML(formatDateES(salida.fecha))} · ${escapeHTML(salida.hora)} · ${escapeHTML(salida.ubicacion)}<br/>
                Valor: <strong>${salida.es_gratuita ? 'Sin costo ($0)' : formatCOP(salida.precio_familia)}</strong> ·
                Cupos: <strong>${cuposMostrados.confirmados} confirmados</strong> / ${cuposMostrados.reservados} reservados (Máx. ${salida.cupo_maximo})<br/>
                Cierre programado: <strong>${salida.fecha_cierre ? new Date(salida.fecha_cierre).toLocaleString() : 'Sin límite'}</strong>
              </p>
            </div>
            <div class="admin-salida-actions">
              <button type="button" class="btn btn-outline btn-sm btn-edit-salida" data-id="${escapeHTML(salida.id)}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm btn-archive-salida" data-id="${escapeHTML(salida.id)}">Archivar</button>
              <button type="button" class="btn btn-danger-ghost btn-sm btn-del-salida" data-id="${escapeHTML(salida.id)}" data-nombre="${escapeHTML(salida.nombre)}">Eliminar</button>
            </div>
          </div>

          <div class="enumerated-box">
            <p class="form-hint">${salida.incluir_acudientes_lista ? 'Incluye niños, jóvenes y acudientes. Cada persona ocupa un cupo.' : 'Incluye únicamente niños y jóvenes.'}</p>
            <div class="enumerated-head">
              <strong>Lista enumerada de asistencia (${filasParticipantes.length})</strong>
              <button
                type="button"
                class="btn btn-outline btn-sm btn-copy-lista"
                data-copy="${escapeHTML(textoCopiar)}"
                ${filasParticipantes.length === 0 ? 'disabled' : ''}
              >
                Copiar lista completa (Formato con comas)
              </button>
            </div>
            ${
              filasParticipantes.length > 0
                ? `<ol class="enumerated-list">${filasParticipantes
                    .map((f) => `<li>${escapeHTML(f.vistaCorta)}</li>`)
                    .join('')}</ol>`
                : `<p class="form-hint">Aún no hay participantes inscritos en esta salida.</p>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.btn-edit-salida').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sal = state.salidas.find((s) => s.id === btn.dataset.id);
      if (sal) openSalidaModal(sal);
    });
  });

  container.querySelectorAll('.btn-del-salida').forEach(btn=>btn.addEventListener('click',()=>{const sal=state.salidas.find(s=>s.id===btn.dataset.id); if(sal) deleteSalida(sal,refreshAllData,notifyBanner);}));
  container.querySelectorAll('.btn-archive-salida').forEach(btn=>btn.addEventListener('click',()=>{const sal=state.salidas.find(s=>s.id===btn.dataset.id); if(sal) archiveSalida(sal,refreshAllData,notifyBanner);}));

  container.querySelectorAll('.btn-copy-lista').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await copyToClipboard(btn.dataset.copy);
      const original = btn.textContent;
      btn.textContent = '¡Lista copiada al portapapeles!';
      setTimeout(() => {
        btn.textContent = original;
      }, 2200);
    });
  });
}

function populateSalidaFilter(state) {
  const select = document.getElementById('filter-inscripcion-salida');
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    `<option value="">Todas las salidas</option>` +
    state.salidas
      .filter(s => !isPastSalida(s) || adminInscripciones.some(i => i.salida_id === s.id && ['pendiente_pago','pago_por_verificar'].includes(i.estado)))
      .map((s) => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.nombre)}</option>`)
      .join('');
  select.value = [...select.options].some(o => o.value === current) ? current : '';
}

function filteredInscripciones(state) {
  const search = document.getElementById('filter-inscripcion-search')?.value.trim().toLowerCase() || '';
  const salidaId = document.getElementById('filter-inscripcion-salida')?.value || '';
  const estado = document.getElementById('filter-inscripcion-estado')?.value || '';

  return adminInscripciones.filter((insc) => {
    if (salidaId && insc.salida_id !== salidaId) return false;
    if (!['pendiente_pago','pago_por_verificar'].includes(insc.estado) && state.salidas.some(s=>s.id===insc.salida_id && isPastSalida(s))) return false;
    if (estado ? insc.estado !== estado : !['pendiente_pago','pago_por_verificar','confirmada'].includes(insc.estado)) return false;
    if (search) {
      const blob = [
        insc.codigo,
        insc.acudiente_nombre,
        textoAcudientesAdicionales(insc),
        insc.whatsapp,
        ...(insc.participantes || []).map((p) => p.nombre)
      ]
        .join(' ')
        .toLowerCase();
      if (!blob.includes(search)) return false;
    }
    return true;
  });
}

function renderAdminInscripcionesTable(state, refreshAllData, notifyBanner) {
  const tbody = document.getElementById('admin-inscripciones-tbody');
  if (!tbody) return;

  const filtered = filteredInscripciones(state);

  if (!filtered.length) {
    crmSelected = null; crmMobileDetail = false;
    tbody.innerHTML = '<p class="state-box">No hay inscripciones que coincidan con los filtros.</p>';
    return;
  }
  if (!filtered.some(i => i.id === crmSelected)) { crmSelected = filtered[0].id; crmMobileDetail = false; }
  const insc = filtered.find(i => i.id === crmSelected);
  const salida = state.salidas.find(s => s.id === insc.salida_id);
  const nombre = i => i.acudiente_nombre && i.acudiente_nombre !== 'Sin acudiente' ? i.acudiente_nombre : 'Sin acudiente registrado';
  const estadoHtml = i => `<span class="status-chip st-${escapeHTML(i.estado)}">${escapeHTML(STATUS_NAMES[i.estado] || i.estado)}</span>`;
      const partHtml = (insc.participantes || [])
        .map((p, pIdx) => {
          const extrasStr = Object.entries(p.extra || {})
            .map(([k, v]) => `<div><small>${escapeHTML(k)}: ${escapeHTML(v)}</small></div>`)
            .join('');
          return `
            <div class="pe-ins-participant">
              <div>
                <strong>${escapeHTML(p.nombre)}</strong>${p.edad == null ? "" : ` (${escapeHTML(p.edad)} años)`}${extrasStr ? `<details class="pe-ins-details"><summary>Datos adicionales</summary>${extrasStr}</details>` : ""}
              </div>
              ${['pendiente_pago','pago_por_verificar','confirmada'].includes(insc.estado) ? `<button type="button" class="btn btn-danger-ghost btn-sm btn-del-single-part" data-insc-id="${escapeHTML(insc.id)}" data-part-idx="${pIdx}" title="Quitar este participante">
                &times; Quitar
              </button>` : ''}
            </div>
          `;
        })
        .join('');

  tbody.innerHTML = `
    <div class="pe-crm-counts">${['confirmada','pago_por_verificar','pendiente_pago'].map(e=>`<div><small>${escapeHTML(STATUS_NAMES[e] || e)}</small><strong>${filtered.filter(i=>i.estado===e).length}</strong></div>`).join('')}</div>
    <div class="pe-crm-layout ${crmMobileDetail?'pe-crm-open':''}">
      <section class="pe-crm-list" aria-label="Inscripciones">
        <h3>Inscripciones (${filtered.length})</h3>
        ${filtered.map(i=>`<button type="button" class="pe-crm-item" data-crm-id="${escapeHTML(i.id)}" aria-pressed="${i.id===crmSelected}"><strong>${escapeHTML(nombre(i))}</strong><small>${escapeHTML(state.salidas.find(s=>s.id===i.salida_id)?.nombre || 'Actividad eliminada')}</small><small>${(i.participantes||[]).length} participantes · ${1+acudientesAdicionales(i).length} acudientes</small><span class="pe-crm-meta">${escapeHTML(formatCOP(i.total_pagar))} ${estadoHtml(i)}</span></button>`).join('')}
      </section>
      <section class="pe-crm-detail" aria-label="Detalle de inscripción">
        <button type="button" class="btn btn-outline pe-crm-back">← Volver a inscripciones</button>
        <small>ACUDIENTE #1</small><h3 tabindex="-1" class="pe-crm-title">${escapeHTML(nombre(insc))}</h3>${estadoHtml(insc)}
        <div class="pe-crm-summary"><div><small>Actividad</small><strong>${escapeHTML(salida?.nombre || 'Actividad eliminada')}</strong></div><div><small>Importe del formulario</small><strong>${escapeHTML(formatCOP(insc.total_pagar))}</strong><small>Verificado: ${escapeHTML(formatCOP(insc.valor_verificado || 0))}</small></div></div>
        <details class="pe-ins-details"><summary>Código</summary><code>${escapeHTML(insc.codigo)}</code></details>
        <h4>Acudientes</h4><div class="pe-crm-guardians">
            ${insc.acudiente_nombre && insc.acudiente_nombre !== 'Sin acudiente' ? `<strong>${escapeHTML(insc.acudiente_nombre)}</strong><br/>` : '<span style="color:var(--text-muted);">Sin responsable</span>'}
            ${insc.whatsapp && insc.whatsapp !== 'Sin teléfono' ? `<span>WA: ${escapeHTML(insc.whatsapp)}</span>` : ''}
            ${insc.correo ? `<br/><small>${escapeHTML(insc.correo)}</small>` : ''}
            ${Object.keys(insc.campos_extra || {}).length ? `<details class="pe-ins-details"><summary>Datos adicionales</summary>${Object.entries(insc.campos_extra || {}).map(([k,v])=>`<div><small>${escapeHTML(k)}: ${escapeHTML(v)}</small></div>`).join('')}</details>` : ""}
            ${htmlAcudientesAdicionales(insc)}

</div>
        <h4>Participantes (${(insc.participantes||[]).length})</h4>${partHtml || '<p>Sin participantes activos</p>'}
        <h4>Acciones administrativas</h4>            <div class="table-actions">
              ${(insc.estado==='pago_por_verificar' || insc.estado==='confirmada') && Number(insc.total_pagar)>0 ? `<button type="button" class="btn btn-outline btn-sm btn-ver-comprobante" data-id="${escapeHTML(insc.id)}">Comprobante</button>` : ''}
              ${
                ['pendiente_pago','pago_por_verificar'].includes(insc.estado)
                  ? `<button type="button" class="btn btn-primary btn-sm btn-confirm-pago" data-id="${escapeHTML(insc.id)}" data-valor="${escapeHTML(insc.total_pagar)}">Aprobar y Confirmar</button>`
                  : ''
              }
              ${
                ['pendiente_pago','pago_por_verificar','confirmada'].includes(insc.estado)
                  ? `<button type="button" class="btn btn-danger-ghost btn-sm btn-cancel-insc" data-id="${escapeHTML(insc.id)}">Cancelar todo</button>`
                  : ''
              }
            </div>

      </section>
    </div>`;
  tbody.querySelectorAll('[data-crm-id]').forEach(btn=>btn.addEventListener('click',()=>{
    crmSelected=btn.dataset.crmId; crmMobileDetail=true;
    renderAdminInscripcionesTable(state,refreshAllData,notifyBanner);
    tbody.querySelector('.pe-crm-title')?.focus();
  }));
  tbody.querySelector('.pe-crm-back')?.addEventListener('click',()=>{
    crmMobileDetail=false; renderAdminInscripcionesTable(state,refreshAllData,notifyBanner);
    tbody.querySelector('[aria-pressed="true"]')?.focus();
  });

  tbody.querySelectorAll('.btn-ver-comprobante').forEach(btn=>btn.onclick=async()=>{try{const {data,error}=await supabase.rpc('pe_admin_comprobante',{p_id:btn.dataset.id});if(error)throw error;if(!data){alert('No hay comprobante disponible. Puede haberse retirado según la política de conservación.');return;}const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:data.mime}));const a=document.createElement('a');a.href=url;a.download='comprobante.'+({'image/png':'png','image/jpeg':'jpg','application/pdf':'pdf'}[data.mime]||'bin');a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch{alert('No se pudo obtener el comprobante.');}});
  tbody.querySelectorAll('.btn-confirm-pago').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const importe = Number(btn.dataset.valor || 0);
      if (!Number.isSafeInteger(importe) || importe < 0) { notifyBanner('Importe del formulario inválido.', 'error'); return; }
      if (!window.confirm(`¿Confirmas un único pago de ${formatCOP(importe)} por este formulario completo, sin multiplicarlo por acudientes? Verifica el comprobante antes de continuar.`)) return;
      btn.disabled = true;
      const { error } = await supabase
        .from('inscripciones')
        .update({
          estado: 'confirmada',
          valor_verificado: importe,
          fecha_verificacion: new Date().toISOString()
        })
        .eq('id', btn.dataset.id).in('estado',['pendiente_pago','pago_por_verificar']).select('id').single();

      btn.disabled = false;
      if (error) {
        notifyBanner('No se pudo confirmar el pago. Actualiza los datos antes de volver a intentar.', 'error');
      } else {
        notifyBanner('Inscripción confirmada y cupo actualizado.', 'success');
        await refreshAllData();
      }
    });
  });

  async function liberar(btn, indice) {
    const i = adminInscripciones.find(x => x.id === (btn.dataset.inscId || btn.dataset.id));
    if (!i || !['pendiente_pago','pago_por_verificar','confirmada'].includes(i.estado)) return;
    if (!window.confirm(indice === null || i.participantes.length <= 1 ? '¿Cancelar la inscripción y liberar sus cupos?' : '¿Quitar este participante y liberar su cupo?')) return;
    btn.disabled = true;
    try {
      const { error } = await supabase.rpc('pe_admin_liberar_cupos', {p_id:i.id,p_indice:indice,p_participantes:i.participantes,p_estado:i.estado});
      if (error) throw error;
      notifyBanner('Cupos liberados.', 'success');
    } catch (error) { notifyBanner(`No se pudo liberar: ${error.message}`, 'error'); }
    finally { await refreshAllData(); btn.disabled = false; }
  }
  tbody.querySelectorAll('.btn-cancel-insc').forEach(btn => btn.addEventListener('click', () => liberar(btn,null)));
  tbody.querySelectorAll('.btn-del-single-part').forEach(btn => btn.addEventListener('click', () => liberar(btn,Number(btn.dataset.partIdx))));

}

function fillTestSalida() {
  const el = id => document.getElementById(id);
  if (el('sal-id').value || restoringSalida || editingArchived) return;
  if (!window.confirm('¿Rellenar los datos de prueba? Se reemplazarán los datos básicos, cupos, precio y cierre. Los campos personalizados se conservarán.')) return;
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Bogota', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(now);
  const part = k => Number(parts.find(p => p.type === k).value);
  const tomorrow = new Date(Date.UTC(part('year'), part('month')-1, part('day')+1));
  const date = tomorrow.toISOString().slice(0,10);
  // datetime-local is interpreted in the browser timezone by the existing save handler.
  const close = new Date(`${date}T08:00:00-05:00`);
  const pad = n => String(n).padStart(2,'0');
  const localClose = `${close.getFullYear()}-${pad(close.getMonth()+1)}-${pad(close.getDate())}T${pad(close.getHours())}:${pad(close.getMinutes())}`;
  const values = {
    'sal-nombre':'PRUEBA — NO INSCRIBIRSE',
    'sal-descripcion':'Actividad de prueba del sistema. No inscribirse ni realizar pagos.',
    'sal-fecha':date, 'sal-hora':'9:00 a.m. – 12:00 p.m.',
    'sal-ubicacion':'Ubicación de prueba', 'sal-punto':'Punto de encuentro de prueba',
    'sal-recomendaciones':'No realizar pagos. Actividad exclusivamente de prueba.',
    'sal-cupo':'20', 'sal-estado':'cerrada', 'sal-fecha-cierre':localClose
  };
  Object.entries(values).forEach(([id,value]) => { el(id).value=value; });
  el('sal-gratuita').checked=true;
  el('sal-gratuita').dispatchEvent(new Event('change'));
}

function openSalidaModal(salida = null, restore = false) {
  restoringSalida = restore;
  editingArchived = !!salida && isArchivedSalida(salida);
  const modal = document.getElementById('modal-salida');
  if (!modal) return;

  const titleEl = document.getElementById('modal-salida-title');
  if (titleEl) titleEl.textContent = salida ? 'Editar Salida' : 'Crear Nueva Salida';

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };

  setVal('sal-id', salida?.id || '');
  const testButton = document.getElementById('btn-salida-prueba');
  if (testButton) testButton.hidden = !!salida || restore;
  const grupo = document.getElementById('sal-grupo-wa');
  grupo.value = ''; grupo.disabled = !!salida;
  if (salida) supabase.rpc('pe_admin_grupo', {p_salida:salida.id}).then(({data,error})=>{
    if(document.getElementById('sal-id').value !== salida.id) return;
    if(error){grupo.placeholder='No se pudo cargar el enlace; vuelve a abrir la salida'; return;}
    grupo.value=data||''; grupo.disabled=false;
  });
  setVal('sal-nombre', salida?.nombre || '');
  setVal('sal-descripcion', salida?.descripcion || '');
  setVal('sal-fecha', salida?.fecha || '');
  setVal('sal-hora', salida?.hora || '');
  setVal('sal-ubicacion', salida?.ubicacion || '');
  setVal('sal-punto', salida?.punto_encuentro || '');

  const esSinCosto = Boolean(salida?.es_gratuita);
  const chkGratuita = document.getElementById('sal-gratuita');
  if (chkGratuita) chkGratuita.checked = esSinCosto;

  const precioInp = document.getElementById('sal-precio');
  if (precioInp) {
    precioInp.value = esSinCosto ? 0 : (salida?.precio_familia ?? 25000);
    precioInp.disabled = esSinCosto;
  }

  setVal('sal-cupo', salida?.cupo_maximo ?? 25);
  setVal('sal-estado', restore ? 'cerrada' : (salida?.estado || 'abierta'));
  if (restore && titleEl) titleEl.textContent = 'Restaurar al catálogo — revisa fecha y cierre';
  setVal('sal-recomendaciones', salida?.recomendaciones || '');
  
  if (salida?.fecha_cierre) {
    const fechaIso = new Date(salida.fecha_cierre).toISOString().slice(0, 16);
    setVal('sal-fecha-cierre', fechaIso);
  } else {
    setVal('sal-fecha-cierre', '');
  }

  const chkAcudiente = document.getElementById('sal-requiere-acudiente');
  if (chkAcudiente) chkAcudiente.checked = salida ? salida.requiere_acudiente !== false : true;

  const chkCorreo = document.getElementById('sal-solicitar-correo');
  if (chkCorreo) chkCorreo.checked = Boolean(salida?.solicitar_correo);

  const chkAcudLista = document.getElementById('sal-incluir-acudientes-lista');
  if (chkAcudLista) chkAcudLista.checked = Boolean(salida?.incluir_acudientes_lista);
  if (chkAcudLista?.checked && chkAcudiente) chkAcudiente.checked = true;

  adultFields = Array.isArray(salida?.campos_acudiente) ? JSON.parse(JSON.stringify(salida.campos_acudiente)) : [];
  renderAdultFields();
  modalCustomFields = Array.isArray(salida?.campos_personalizados)
    ? JSON.parse(JSON.stringify(salida.campos_personalizados))
    : [];
  if (salida && salida.incluir_edad !== false && !modalCustomFields.some(f => f.label === "Edad")) modalCustomFields.push({label:"Edad",visible:true,required:true,incluir_al_copiar:true});
  renderModalCustomFields();

  modal.classList.remove('hidden');
}

function closeSalidaModal() {
  const modal = document.getElementById('modal-salida');
  if (modal) modal.classList.add('hidden');
}

function addCustomFieldToModal(label) {
  if (modalCustomFields.some((f) => f.label.toLowerCase() === label.toLowerCase())) return;
  modalCustomFields.push({ label, visible: true, required: true, incluir_al_copiar: true });
  renderModalCustomFields();
}

function renderModalCustomFields() {
  const container = document.getElementById('modal-campos-lista');
  if (!container) return;

  if (modalCustomFields.length === 0) {
    container.innerHTML = `<p class="form-hint">No hay campos personalizados adicionales por participante.</p>`;
    return;
  }

  container.innerHTML = modalCustomFields
    .map(
      (f, idx) => `
      <div class="custom-field-item" style="flex-wrap:wrap; gap:8px;">
        <strong>${escapeHTML(f.label)}</strong>
        <div class="custom-field-controls" style="flex-wrap:wrap; gap:12px;">
          <label class="checkbox-label">
            <input type="checkbox" class="cf-vis" data-idx="${idx}" ${f.visible !== false ? 'checked' : ''} />
            <span>Mostrar</span>
          </label>
          <label class="checkbox-label">
            <input type="checkbox" class="cf-req" data-idx="${idx}" ${f.required ? 'checked' : ''} />
            <span>Obligatorio</span>
          </label>
          <label class="checkbox-label" title="Marca esto si deseas que este dato aparezca en la lista copiada al portapapeles">
            <input type="checkbox" class="cf-copy" data-idx="${idx}" ${f.incluir_al_copiar !== false ? 'checked' : ''} />
            <span>Incluir al copiar</span>
          </label>
          <button type="button" class="btn btn-danger-ghost btn-sm cf-del" data-idx="${idx}">Quitar</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.cf-vis').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      modalCustomFields[Number(e.target.dataset.idx)].visible = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-req').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      modalCustomFields[Number(e.target.dataset.idx)].required = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-copy').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      modalCustomFields[Number(e.target.dataset.idx)].incluir_al_copiar = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      modalCustomFields.splice(Number(btn.dataset.idx), 1);
      renderModalCustomFields();
    });
  });
}

function renderAdultFields() {
  const container = document.getElementById('adult-field-list');
  if (!container) return;

  if (adultFields.length === 0) {
    container.innerHTML = `<p class="form-hint">No hay campos personalizados adicionales del acudiente.</p>`;
    return;
  }

  container.innerHTML = adultFields
    .map(
      (f, idx) => `
      <div class="custom-field-item" style="flex-wrap:wrap; gap:8px;">
        <strong>${escapeHTML(f.label)}</strong>
        <div class="custom-field-controls" style="flex-wrap:wrap; gap:12px;">
          <label class="checkbox-label">
            <input type="checkbox" class="cf-vis" data-idx="${idx}" ${f.visible !== false ? 'checked' : ''} />
            <span>Mostrar</span>
          </label>
          <label class="checkbox-label">
            <input type="checkbox" class="cf-req" data-idx="${idx}" ${f.required ? 'checked' : ''} />
            <span>Obligatorio</span>
          </label>
          <label class="checkbox-label" title="Marca esto si deseas que este dato aparezca en la lista copiada al portapapeles">
            <input type="checkbox" class="cf-copy" data-idx="${idx}" ${f.incluir_al_copiar !== false ? 'checked' : ''} />
            <span>Incluir al copiar</span>
          </label>
          <button type="button" class="btn btn-danger-ghost btn-sm cf-del" data-idx="${idx}">Quitar</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.cf-vis').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      adultFields[Number(e.target.dataset.idx)].visible = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-req').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      adultFields[Number(e.target.dataset.idx)].required = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-copy').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      adultFields[Number(e.target.dataset.idx)].incluir_al_copiar = e.target.checked;
    });
  });
  container.querySelectorAll('.cf-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      adultFields.splice(Number(btn.dataset.idx), 1);
      renderAdultFields();
    });
  });
}

async function saveSalidaFromModal(refreshAllData, notifyBanner) {
  const id = document.getElementById('sal-id')?.value || '';
  if (document.getElementById('sal-incluir-acudientes-lista')?.checked && !document.getElementById('sal-requiere-acudiente')?.checked) { notifyBanner('Activa los datos del acudiente para incluirlo en la lista.', 'error'); return; }
  const esSinCosto = document.getElementById('sal-gratuita')?.checked || false;
  const fechaCierreVal = document.getElementById('sal-fecha-cierre')?.value;
  const precio = Number(document.getElementById('sal-precio')?.value);
  if (!esSinCosto && (!Number.isSafeInteger(precio) || precio < 1000 || precio > 2147483647)) {
    notifyBanner('Ingresa un precio entero desde $1.000 hasta $2.147.483.647 COP o selecciona visita sin costo.', 'error');
    return;
  }

  if (adultFields.some(f=>f.visible !== false) && !document.getElementById('sal-requiere-acudiente')?.checked) { notifyBanner('Activa la información del acudiente para solicitar sus campos.', 'error'); return; }
  const grupo = document.getElementById('sal-grupo-wa');
  const enlace = grupo.value.trim();
  if(grupo.disabled || (enlace && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{10,100}$/.test(enlace))){notifyBanner('Carga o ingresa un enlace válido de invitación de WhatsApp, sin parámetros.', 'error');return;}
  const payload = {
    nombre: document.getElementById('sal-nombre')?.value.trim() || '',
    descripcion: document.getElementById('sal-descripcion')?.value.trim() || '',
    fecha: document.getElementById('sal-fecha')?.value || '',
    hora: document.getElementById('sal-hora')?.value.trim() || '',
    ubicacion: document.getElementById('sal-ubicacion')?.value.trim() || '',
    punto_encuentro: document.getElementById('sal-punto')?.value.trim() || '',
    es_gratuita: esSinCosto,
    precio_familia: esSinCosto ? 0 : precio,
    cupo_maximo: Number(document.getElementById('sal-cupo')?.value || 25),
    estado: document.getElementById('sal-estado')?.value || 'abierta',
    recomendaciones: document.getElementById('sal-recomendaciones')?.value.trim() || '',
    fecha_cierre: fechaCierreVal ? new Date(fechaCierreVal).toISOString() : null,
    requiere_acudiente: document.getElementById('sal-requiere-acudiente')?.checked ?? true,
    solicitar_correo: document.getElementById('sal-solicitar-correo')?.checked ?? false,
    permitir_acompanantes: false,
    incluir_acudientes_lista: document.getElementById('sal-incluir-acudientes-lista')?.checked ?? false,
    incluir_edad: false,
    campos_personalizados: modalCustomFields,
    campos_acudiente: adultFields,
    campos_acompanantes: []
  };

  if (editingArchived && !restoringSalida) { payload.archivada_manual=true; payload.estado='cerrada'; }
  if (restoringSalida) {
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part = k=>today.find(x=>x.type===k).value;
    const localDate = `${part('year')}-${part('month')}-${part('day')}`;
    if (payload.fecha <= localDate || !['abierta','cerrada'].includes(payload.estado) || (payload.estado==='abierta' && payload.fecha_cierre && Date.parse(payload.fecha_cierre)<=Date.now())) { notifyBanner('Para restaurar, elige una fecha futura y revisa el estado y cierre de inscripciones.', 'error'); return; }
    payload.archivada_manual=false;
  }
  const btn = document.getElementById('btn-save-salida');
  if (btn) btn.disabled = true;

  try {
    const query = id
      ? supabase.from('salidas').update(payload).eq('id', id)
      : supabase.from('salidas').insert(payload);

    const { data: saved, error } = await query.select('id').single();
    if (error) throw error;
    document.getElementById('sal-id').value=saved.id;
    const {error: grupoError}=await supabase.rpc('pe_admin_guardar_grupo',{p_salida:saved.id,p_url:enlace});
    if(grupoError) throw grupoError;

    closeSalidaModal();
    notifyBanner(id ? 'Salida actualizada correctamente.' : 'Nueva salida publicada.', 'success');
    await refreshAllData();
  } catch (err) {
    notifyBanner(`Error al guardar salida: ${err.message}`, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function populateConfigForm(state) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };

  setVal('cfg-nombre-comunidad', state.config?.nombre_comunidad || 'Pequeños Exploradores');
  setVal('cfg-whatsapp', state.config?.whatsapp_admin || '');
  setVal('cfg-nequi-telefono', state.config?.nequi_telefono || '');
  setVal('cfg-llave-breb', state.config?.llave_breb || '');
  setVal('cfg-correo', state.config?.correo_contacto || '');
  setVal('cfg-politica', state.config?.politica_datos || '');

  const img = document.getElementById('admin-qr-preview-img');
  const empty = document.getElementById('admin-qr-empty');
  const btnRemove = document.getElementById('btn-remove-qr');

  if (state.config?.qr_nequi_url) {
    if (img) { setSafeImage(img, state.config.qr_nequi_url); }
    if (empty) empty.classList.add('hidden');
    if (btnRemove) btnRemove.classList.remove('hidden');
  } else {
    if (img) img.classList.add('hidden');
    if (empty) empty.classList.remove('hidden');
    if (btnRemove) btnRemove.classList.add('hidden');
  }

  const logoImg = document.getElementById('admin-logo-preview-img');
  const logoEmpty = document.getElementById('admin-logo-empty');
  const btnRemoveLogo = document.getElementById('btn-remove-logo');

  if (state.config?.logo_url) {
    if (logoImg) { setSafeImage(logoImg, state.config.logo_url); }
    if (logoEmpty) logoEmpty.classList.add('hidden');
    if (btnRemoveLogo) btnRemoveLogo.classList.remove('hidden');
  } else {
    if (logoImg) logoImg.classList.add('hidden');
    if (logoEmpty) logoEmpty.classList.add('hidden');
    if (btnRemoveLogo) btnRemoveLogo.classList.add('hidden');
  }
}

async function saveCommunityConfig(refreshAllData, notifyBanner) {
  const numero=document.getElementById('cfg-nequi-telefono')?.value.trim() || '';
  if(numero && !/^3\d{9}$/.test(numero)){notifyBanner('Número Nequi inválido: usa 10 dígitos.', 'error');return;}
  const payload = {
    nequi_telefono: numero,
    nombre_comunidad: document.getElementById('cfg-nombre-comunidad')?.value.trim() || 'Pequeños Exploradores',
    whatsapp_admin: document.getElementById('cfg-whatsapp')?.value.trim() || '',
    llave_breb: document.getElementById('cfg-llave-breb')?.value.trim() || '',
    correo_contacto: document.getElementById('cfg-correo')?.value.trim() || '',
    politica_datos: document.getElementById('cfg-politica')?.value.trim() || ''
  };

  const { error } = await supabase.from('configuracion').update(payload).eq('id', 1);
  if (error) {
    notifyBanner(`Error guardando configuración: ${error.message}`, 'error');
  } else {
    notifyBanner('Configuración actualizada.', 'success');
    await refreshAllData();
  }
}

async function uploadNequiQRFile(file, refreshAllData, notifyBanner) {
  try {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const filePath = `qr-nequi-${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('nequi-qr')
      .upload(filePath, file, { upsert: true });

    if (uploadError) throw uploadError;

    const { data: pubData } = supabase.storage.from('nequi-qr').getPublicUrl(filePath);
    const { error: dbError } = await supabase
      .from('configuracion')
      .update({ qr_nequi_url: pubData.publicUrl })
      .eq('id', 1);

    if (dbError) throw dbError;

    notifyBanner('Código QR actualizado correctamente.', 'success');
    await refreshAllData();
  } catch (err) {
    console.error("Error subiendo QR:", err);
    notifyBanner(`Error al subir QR: ${err.message || err}`, 'error');
  }
}

async function uploadLogoFile(file, refreshAllData, notifyBanner) {
  try {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const filePath = `logo-superior-${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('nequi-qr')
      .upload(filePath, file, { upsert: true });

    if (uploadError) throw uploadError;

    const { data: pubData } = supabase.storage.from('nequi-qr').getPublicUrl(filePath);
    const { error: dbError } = await supabase
      .from('configuracion')
      .update({ logo_url: pubData.publicUrl })
      .eq('id', 1);

    if (dbError) throw dbError;

    notifyBanner('Logotipo superior actualizado correctamente.', 'success');
    await refreshAllData();
  } catch (err) {
    console.error("Error subiendo logotipo:", err);
    notifyBanner(`Error al subir logotipo: ${err.message || err}`, 'error');
  }
}

function exportInscripcionesCSV(state) {
  const headers = [
    'Codigo',
    'Salida',
    'Estado',
    'Responsable',
    'WhatsApp',
    'Correo',
    'Acudientes adicionales',
    'Participantes',
    'Valor_Total_COP'
  ];

  const rows = filteredInscripciones(state).map((i) => {
    const sal = state.salidas.find((s) => s.id === i.salida_id);
    const parts = (i.participantes || [])
      .map((p) => {
        const ext = Object.entries(p.extra || {})
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
        return `${p.nombre}${p.edad == null ? "" : ` (${p.edad} años)`}${ext ? " - " + ext : ""}`;
      })
      .join(' | ');

    return [
      i.codigo,
      sal?.nombre || '',
      STATUS_NAMES[i.estado] || i.estado,
      i.acudiente_nombre,
      i.whatsapp,
      i.correo,
      textoAcudientesAdicionales(i),
      parts,
      i.total_pagar
    ];
  });

  downloadCSV(`pequenos-exploradores-inscripciones-${new Date().toISOString().slice(0, 10)}.csv`, [
    headers,
    ...rows
  ]);
}
export function refreshArchiveViews(state, refreshAllData, notifyBanner) {
 if (!state.adminUser) return;
 renderAdminKPIs(state);
 renderAdminSalidasAndLists(state, refreshAllData, notifyBanner);
 populateSalidaFilter(state);
 renderAdminInscripcionesTable(state, refreshAllData, notifyBanner);
 if (!document.getElementById('tab-historial')?.classList.contains('hidden')) renderHistory(state);
}

async function cargarEstadisticas(state,mostrar){
 if(!state.adminUser)return;
 const usuario=state.adminUser;
 const root=document.getElementById('pe-visitas-datos');
 try{
 const {data,error}=await supabase.rpc('pe_estadisticas_sitio');
 if(!state.adminUser||state.adminUser!==usuario)return;
 if(error||!data)throw new Error('no disponible');
 const ajuste=await supabase.rpc('pe_recaudo_estado');
 if(state.adminUser!==usuario)return;
 const boton=document.getElementById('pe-recaudo-editar');
 const campo=document.getElementById('pe-recaudo-valor');
 if(!ajuste.error&&ajuste.data){
 document.getElementById('kpi-recaudo').textContent=formatCOP(ajuste.data.total);
 if(campo.disabled||campo.value===boton.dataset.total||boton.disabled){campo.value=String(ajuste.data.total);boton.dataset.total=String(ajuste.data.total);}
 campo.disabled=false;
 boton.disabled=false;
 }else{document.getElementById('kpi-recaudo').textContent='—';campo.value='';campo.disabled=true;boton.disabled=true;delete boton.dataset.total;}
 if(!mostrar)return;
 root.replaceChildren();
 for(const [label,key] of [['Hoy','hoy'],['Este mes','mes'],['Este año','anio'],['Máximo diario','maximo'],['Total histórico','total'],['Últimos 7 días','ultimos7']]){
 const card=document.createElement('div');card.className='kpi-card';const l=document.createElement('span');l.className='kpi-label';l.textContent=label;const v=document.createElement('strong');v.className='kpi-val';v.textContent=Number(data[key]).toLocaleString('es-CO');card.append(l,v);root.append(card);}
 const serie=document.getElementById('pe-visitas-serie');serie.replaceChildren();
 for(const item of data.serie||[]){const row=document.createElement('p');row.textContent=item.dia+' · '+Number(item.visitas).toLocaleString('es-CO')+' visitas';serie.append(row);}
 }catch{if(state.adminUser===usuario&&mostrar)root.textContent='Estadísticas no disponibles. Revisa la migración SQL.';}
}
