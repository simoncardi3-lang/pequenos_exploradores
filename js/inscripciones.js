import { PE32_WORKER_URL } from './config.js?v=3.3.2';
import { tokenCaptcha, resetCaptcha } from './captcha.js?v=3.3.2';
import { isArchivedSalida } from './utils.js?v=3.3.2';
import { tokenRegistro, tokenActual, invitacionRecibo } from './dispositivo.js?v=3.3.2';
import { setSafeImage } from './utils.js?v=3.3.2';
// ============================================================================
// MÓDULO DE INSCRIPCIÓN FAMILIAR CON FORMULARIOS DINÁMICOS Y HABEAS DATA
// ============================================================================

import { supabase } from './supabase.js?v=3.3.2';
import { escapeHTML, formatCOP, formatDateES } from './utils.js?v=3.3.2';

let participantesDraft = [];
let acudientesDraft = [];
let salidaFormularioId = null;
let enviando = false;
// Carga independiente para conservar el formulario si falla el recurso visual.
let iniciarFichas;
let celebrarFichas;
import('./fichas.js?v=fichas-confetti-1').then(mod => { iniciarFichas = mod.iniciarFichas; celebrarFichas = mod.celebrarInscripcion; }).catch(() => {});
let estadoCupos = null;
function actualizarCuposFamilia(salida){
  const nodo=document.getElementById('pe-cupos-familia');
  if(!nodo)return;
  if(!salida||!estadoCupos){nodo.textContent='';return;}
  const adultos=salida.incluir_acudientes_lista && salida.requiere_acudiente!==false ? 1+acudientesDraft.length : 0;
  const necesarios=participantesDraft.length+adultos;
  const disponibles=Math.max(0,Number(salida.cupo_maximo)-(estadoCupos.cuposMap.get(salida.id)?.reservados||0));
  nodo.textContent=`Cupos de esta familia: ${necesarios} (${participantesDraft.length} niños/jóvenes${adultos?' + '+adultos+' adultos':''}). Disponibles: ${disponibles}.`+(necesarios>disponibles?' No hay cupos suficientes.':'');
  nodo.style.color=necesarios>disponibles?'#b91c1c':'';
}


export function initInscripcionModule(state, onRegistrationSuccess) {
  const selectSalida = document.getElementById('select-salida-inscripcion');
  const form = document.getElementById('form-inscripcion');
  const btnAddPart = document.getElementById('btn-add-participante');

  if (selectSalida) {
    selectSalida.addEventListener('change', () => {
      state.selectedSalidaId = selectSalida.value;
      syncInscripcionView(state);
    });
  }

  if (btnAddPart) {
    btnAddPart.addEventListener('click', () => {
      const salida = state.salidas.find((s) => s.id === state.selectedSalidaId);
      const camposSalida = salida?.campos_personalizados || [];
      const extraObj = Object.create(null);
      camposSalida.forEach(c => { extraObj[c.label] = ''; });

      if (participantesDraft.length >= 15) { showFormError('Máximo 15 participantes por inscripción. Consulta con coordinación.'); return; }
      participantesDraft.push({ nombre: '', edad: '', extra: extraObj });
      renderParticipantesRows(salida);
      actualizarCuposFamilia(salida);
    });
  }

  document.getElementById('btn-add-acudiente')?.addEventListener('click', () => {
    const salida = state.salidas.find(s=>s.id===state.selectedSalidaId);
    if (!salida || salida.requiere_acudiente===false || acudientesDraft.length>=MAX_ADICIONALES) return;
    acudientesDraft.push(nuevoAcudiente());
    renderAcudientesAdicionales(salida); actualizarCuposFamilia(salida);
  });

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await handleInscripcionSubmit(state, onRegistrationSuccess);
    });
  }
}

export function resetInscripcionFlow(state, preselectedSalidaId = null) {
  if (preselectedSalidaId) {
    state.selectedSalidaId = preselectedSalidaId;
  }
  
  const salida = state.salidas.find((s) => s.id === state.selectedSalidaId);
  const camposSalida = salida?.campos_personalizados || [];
  const extraObj = Object.create(null);
  camposSalida.forEach(c => { extraObj[c.label] = ''; });

  participantesDraft = [{ nombre: '', edad: '', extra: extraObj }];

  const form = document.getElementById('form-inscripcion');
  if (form) form.reset();
  acudientesDraft = [];
  salidaFormularioId = null;
  
  const errBox = document.getElementById('inscripcion-error');
  if (errBox) errBox.classList.add('hidden');
  
  const formWrap = document.getElementById('inscripcion-form-wrapper');
  if (formWrap) formWrap.classList.remove('hidden');
  
  const pagoWrap = document.getElementById('inscripcion-pago-wrapper');
  if (pagoWrap) pagoWrap.classList.add('hidden');

  syncInscripcionView(state);
}

export function syncInscripcionView(state) {
  estadoCupos=state;
  const selectSalida = document.getElementById('select-salida-inscripcion');
  if (!selectSalida) return;

  const abiertas = state.salidas.filter((s) => {
    const c = state.cuposMap.get(s.id) || { reservados: 0 };
    return !isArchivedSalida(s) && (!s.fecha_cierre || Date.parse(s.fecha_cierre)>Date.now()) && s.estado === 'abierta' && s.cupo_maximo - c.reservados >= (s.incluir_acudientes_lista && s.requiere_acudiente!==false ? 2 : 1);
  });

  const btnSubmit = document.getElementById('btn-submit-inscripcion');

  if (abiertas.length === 0) {
    selectSalida.innerHTML = `<option value="">No hay salidas abiertas en este momento</option>`;
    const resumenBox = document.getElementById('inscripcion-salida-resumen');
    if (resumenBox) resumenBox.classList.add('hidden');
    if (btnSubmit) btnSubmit.disabled = true;
    mostrarPagoFormulario(state,null);
    renderAcudientesAdicionales(null); actualizarCuposFamilia(null);
    return;
  }

  if (btnSubmit) btnSubmit.disabled = enviando;

  selectSalida.innerHTML = abiertas
    .map(
      (s) =>
        `<option value="${escapeHTML(s.id)}" ${s.id === state.selectedSalidaId ? 'selected' : ''}>
          ${escapeHTML(s.nombre)} — ${escapeHTML(formatDateES(s.fecha))}
        </option>`
    )
    .join('');

  if (!state.selectedSalidaId || !abiertas.some((s) => s.id === state.selectedSalidaId)) {
    state.selectedSalidaId = abiertas[0].id;
    selectSalida.value = state.selectedSalidaId;
  }

  const salida = state.salidas.find((s) => s.id === state.selectedSalidaId);
  if (!salida) return;
  const cambioSalida = salidaFormularioId !== salida.id;
  if(cambioSalida){
    acudientesDraft=[];
    const file=document.getElementById('pe-comprobante-inscripcion');if(file)file.value='';
    document.getElementById('adult-extra-form')?.replaceChildren();
    salidaFormularioId=salida.id;
  }
  const cupoInfo = state.cuposMap.get(salida.id) || { reservados: 0 };
  const disponibles = Math.max(salida.cupo_maximo - cupoInfo.reservados, 0);

  const resumenBox = document.getElementById('inscripcion-salida-resumen');
  if (resumenBox) {
    resumenBox.classList.remove('hidden');
    resumenBox.innerHTML = `
      <strong>${escapeHTML(salida.nombre)}</strong><br/>
      Fecha: ${escapeHTML(formatDateES(salida.fecha))} · Hora: ${escapeHTML(salida.hora)}<br/>
      Punto de encuentro: ${escapeHTML(salida.punto_encuentro)} · Cupos disponibles: <strong>${disponibles}</strong>
    `;
  }

  const avisoLista = document.getElementById('pe-acudientes-lista-aviso');
  if (avisoLista) avisoLista.textContent = salida.incluir_acudientes_lista
    ? 'Cada niño, joven y acudiente ocupa un cupo. El precio sigue siendo por familia.'
    : 'Los acudientes adicionales no aumentan el precio ni ocupan cupos de participantes.';

  const bloqueAcudiente = document.getElementById('bloque-acudiente');
  const inpAcudiente = document.getElementById('inp-acudiente-nombre');
  const inpWhatsapp = document.getElementById('inp-whatsapp');
  const whatsappWrap = document.getElementById('campo-whatsapp-wrap');
  const correoWrap = document.getElementById('campo-correo-wrap');
  const inpCorreo = document.getElementById('inp-correo');

  if (salida.requiere_acudiente === false) {
    if (bloqueAcudiente) bloqueAcudiente.classList.add('hidden');
    if (inpAcudiente) { inpAcudiente.required = false; inpAcudiente.value = ''; }
    if (inpWhatsapp) { inpWhatsapp.required = false; inpWhatsapp.value = ''; }
    if (whatsappWrap) whatsappWrap.classList.add('hidden');
    if (correoWrap) correoWrap.classList.add('hidden');
    if (inpCorreo) { inpCorreo.required = false; inpCorreo.value = ''; }
  } else {
    if (bloqueAcudiente) bloqueAcudiente.classList.remove('hidden');
    if (inpAcudiente) inpAcudiente.required = true;
    
    if (inpWhatsapp) inpWhatsapp.required = false;
    const asksWhatsapp = (salida.campos_acudiente || []).some(f => f.visible !== false && /whats.?app|tel[eé]fono|celular/i.test(f.label || ''));
    if (whatsappWrap) whatsappWrap.classList.toggle('hidden', !asksWhatsapp);
    if (inpWhatsapp) inpWhatsapp.required = !!asksWhatsapp;

    if (salida.solicitar_correo) {
      if (correoWrap) correoWrap.classList.remove('hidden');
      if (inpCorreo) inpCorreo.required = true;
    } else {
      if (correoWrap) correoWrap.classList.add('hidden');
      if (inpCorreo) { inpCorreo.required = false; inpCorreo.value = ''; }
    }
  }

  const adultBox = document.getElementById('adult-extra-form');
  if (adultBox) {
    const oldValues=new Map([...adultBox.querySelectorAll("input[data-adult-field]")].map(i=>[i.dataset.adultField,i.value]));
    adultBox.replaceChildren();
    if (salida.requiere_acudiente !== false) for (const f of (salida.campos_acudiente || []).filter(f=>f.visible !== false)) {
      const wrap=document.createElement('div'); wrap.className='form-group';
      const label=document.createElement('label'); label.className='form-label'; label.textContent=f.label+(f.required?' *':'');
      const input=document.createElement('input'); input.type='text'; input.className='form-control'; input.maxLength=2000; input.required=!!f.required; input.dataset.adultField=f.label; input.value=oldValues.get(f.label)||'';
      label.append(input); wrap.append(label); adultBox.append(wrap);
    }
  }
  renderAcudientesAdicionales(salida); actualizarCuposFamilia(salida);
  mostrarPagoFormulario(state,salida);
  ensureHabeasDataBox();

  const camposSalida = salida.campos_personalizados || [];
  participantesDraft.forEach(p => {
    if (!p.extra) p.extra = {};
    camposSalida.forEach(c => {
      if (!Object.hasOwn(p.extra, c.label)) Object.defineProperty(p.extra, c.label, {value: '', writable: true, enumerable: true, configurable: true});
    });
  });

  renderParticipantesRows(salida);
      actualizarCuposFamilia(salida);

  const esSinCosto = salida.es_gratuita || Number(salida.precio_familia) === 0;
  const valorDisplay = document.getElementById('total-valor-display');
  const totalNota = document.getElementById('total-nota');

  if (valorDisplay) {
    valorDisplay.textContent = esSinCosto ? '$0 COP (Sin costo)' : `${formatCOP(salida.precio_familia)} COP`;
  }
  if (totalNota) {
    totalNota.textContent = esSinCosto
      ? 'Actividad sin costo económico · Inscripción inmediata'
      : 'Tarifa única familiar. El cupo se asigna al enviar la inscripción con el comprobante.';
  }
}

function ensureHabeasDataBox() {
  const form = document.getElementById('form-inscripcion');
  if (!form) return;
  if (document.getElementById('habeas-data-container')) return;

  const btnSubmit = document.getElementById('btn-submit-inscripcion');
  const div = document.createElement('div');
  div.id = 'habeas-data-container';
  div.className = 'consent-box';
  div.innerHTML = `
    <label class="checkbox-label" style="display: flex; align-items: flex-start; gap: 10px; background: #f9fafb; padding: 14px; border-radius: 8px; border: 1px solid #e5e7eb; margin-top: 10px; cursor: pointer;">
      <input type="checkbox" id="chk-habeas-data" required style="margin-top: 4px; width: 18px; height: 18px; cursor: pointer;" />
      <span style="font-size: 0.85rem; color: #4b5563; line-height: 1.4;">Autorizo de manera previa, expresa e informada el tratamiento de mis datos personales y los de los menores a mi cargo para los fines logísticos, de seguridad y de comunicación de las salidas de la comunidad homeschool, en cumplimiento de la Ley 1581 de 2012 (Habeas Data). *</span>
    </label>
  `;

  if (btnSubmit) {
    form.insertBefore(div, btnSubmit);
  } else {
    form.appendChild(div);
  }
}

function renderParticipantesRows(salida) {
  const container = document.getElementById('lista-participantes-form');
  if (!container) return;

  const camposVisibles = (salida?.campos_personalizados || []).filter((c) => c.visible !== false);
  const incluirEdad = salida.incluir_edad !== false;

  container.innerHTML = participantesDraft
    .map((p, idx) => {
      const edadHtml = incluirEdad ? `
        <div>
          <label class="form-label">Edad (años) *</label>
          <input type="number" class="form-control part-edad" data-idx="${idx}" value="${escapeHTML(p.edad)}" min="0" max="18" placeholder="Ej. 8" required />
        </div>
      ` : '';

      const extraHtml = camposVisibles
        .map((campo) => {
          const val = escapeHTML(p.extra?.[campo.label] || '');
          return `
            <div class="form-group" style="margin-top:8px;">
              <label class="form-label">${escapeHTML(campo.label)} ${campo.required ? '*' : '(opcional)'}</label>
              <input
                type="text"
                class="form-control part-extra-inp"
                data-idx="${idx}"
                data-label="${escapeHTML(campo.label)}"
                value="${val}"
                ${campo.required ? 'required' : ''}
                placeholder="Ingresa ${escapeHTML(campo.label.toLowerCase())}"
              />
            </div>
          `;
        })
        .join('');

      return `
        <div class="dynamic-row-card" style="display:block;">
          <div class="form-grid-2" style="margin-bottom:8px;">
            <div>
              <label class="form-label">Nombre completo del participante #${idx + 1} *</label>
              <input type="text" class="form-control part-nombre" data-idx="${idx}" value="${escapeHTML(p.nombre)}" placeholder="Nombre y apellido" required />
            </div>
            ${edadHtml}
          </div>
          ${extraHtml}
          <div style="margin-top:10px; text-align:right;">
            ${
              participantesDraft.length > 1
                ? `<button type="button" class="btn btn-danger-ghost btn-sm btn-del-part" data-idx="${idx}">Quitar participante</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.part-nombre').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      participantesDraft[Number(e.target.dataset.idx)].nombre = e.target.value;
    });
  });

  container.querySelectorAll('.part-edad').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      participantesDraft[Number(e.target.dataset.idx)].edad = e.target.value;
    });
  });

  container.querySelectorAll('.part-extra-inp').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      const pIdx = Number(e.target.dataset.idx);
      const label = e.target.dataset.label;
      Object.defineProperty(participantesDraft[pIdx].extra, label, {value: e.target.value, writable: true, enumerable: true, configurable: true});
    });
  });

  container.querySelectorAll('.btn-del-part').forEach((btn) => {
    btn.addEventListener('click', () => {
      participantesDraft.splice(Number(btn.dataset.idx), 1);
      renderParticipantesRows(salida);
      actualizarCuposFamilia(salida);
    });
  });
}

async function handleInscripcionSubmit(state, onRegistrationSuccess) {
  if (enviando) return;
  const errorBox = document.getElementById('inscripcion-error');
  const btnSubmit = document.getElementById('btn-submit-inscripcion');
  if (errorBox) errorBox.classList.add('hidden');

  const chkHabeas = document.getElementById('chk-habeas-data');
  if (chkHabeas && !chkHabeas.checked) {
    showFormError('Debes autorizar el tratamiento de datos personales (Habeas Data) para continuar.');
    return;
  }

  const salida = state.salidas.find((s) => s.id === state.selectedSalidaId);
  if (!salida) {
    showFormError('Selecciona una salida válida.');
    return;
  }

  if (isArchivedSalida(salida) || salida.estado !== 'abierta' || (salida.fecha_cierre && Date.parse(salida.fecha_cierre)<=Date.now())) { showFormError('Las inscripciones de esta salida están cerradas.'); return; }
  const adultExtra = Object.create(null);
  for (const input of document.querySelectorAll('#adult-extra-form input[data-adult-field]')) {
    if (input.required && !input.value.trim()) { showFormError('Completa los campos obligatorios del acudiente.'); return; }
    adultExtra[input.dataset.adultField] = input.value.trim();
  }
  const requiereAcudiente = salida.requiere_acudiente !== false;
  const acudienteNombre = requiereAcudiente ? document.getElementById('inp-acudiente-nombre')?.value.trim() : '';
  const whatsappFinal = requiereAcudiente && (salida.campos_acudiente || []).some(f => f.visible !== false && /whats.?app|tel[eé]fono|celular/i.test(f.label || '')) ? (document.getElementById('inp-whatsapp')?.value.trim() || '') : '';
  const correo = requiereAcudiente && salida.solicitar_correo ? document.getElementById('inp-correo')?.value.trim() : '';

  if (requiereAcudiente && !acudienteNombre) {
    showFormError('Por favor ingresa el nombre completo del adulto responsable.');
    return;
  }

  if (requiereAcudiente && salida.solicitar_correo && !correo) {
    showFormError('Por favor ingresa el correo electrónico obligatorio.');
    return;
  }

  const incluirEdad = salida.incluir_edad !== false;
  const participantesValidos = participantesDraft.map((p) => ({
    nombre: p.nombre.trim(),
    edad: incluirEdad ? (p.edad === "" ? null : Number(p.edad)) : null,
    extra: p.extra || {}
  }));

  if (
    participantesValidos.length === 0 || participantesValidos.length > 15 ||
    participantesValidos.some((p) => !p.nombre || p.nombre.length > 200 || (incluirEdad && (!Number.isInteger(p.edad) || p.edad < 0 || p.edad > 18)))
  ) {
    showFormError('Completa los campos obligatorios de todos los participantes.');
    return;
  }

  const camposSalida = salida.campos_personalizados || [];
  for (let i = 0; i < participantesValidos.length; i++) {
    const p = participantesValidos[i];
    for (const c of camposSalida) {
      if (c.visible !== false && c.label === "Edad" && p.extra[c.label] && !/^(0|[1-9]|1[0-8])$/.test(p.extra[c.label].trim())) { showFormError("Edad inválida (0 a 18 años)."); return; }
      if (c.visible !== false && c.required && !p.extra[c.label]?.trim()) {
        showFormError(`El campo "${c.label}" es obligatorio para el participante #${i + 1} (${p.nombre || 'Sin nombre'}).`);
        return;
      }
    }
  }

  const esSinCosto = salida.es_gratuita || Number(salida.precio_familia) === 0;
  const totalEsperado = esSinCosto ? 0 : Number(salida.precio_familia);
  if (!Number.isSafeInteger(totalEsperado) || totalEsperado<0 || totalEsperado>2147483647) {showFormError('Valor de actividad inválido.');return;}
  enviando = true;
  let fichas;
  const textoOriginal = btnSubmit?.textContent;
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.setAttribute('aria-busy', 'true');
    btnSubmit.textContent = 'Registrando inscripción…';
  }
  try {
    const adicionales=validarAcudientesAdicionales(salida);
    const necesarios=participantesValidos.length+(salida.incluir_acudientes_lista ? (requiereAcudiente?1:0)+adicionales.length : 0);
    const disponibles=Math.max(0,Number(salida.cupo_maximo)-(state.cuposMap.get(salida.id)?.reservados||0));
    if(necesarios>disponibles)throw new Error(`Esta familia necesita ${necesarios} cupos y solo hay ${disponibles} disponibles. Revisa los asistentes antes de pagar.`);
    const comprobante=await leerComprobante(salida);
    const dispositivo=tokenRegistro();
    const captcha=await tokenCaptcha('inscripcion');
    if(!captcha)throw new Error('Completa la verificación de seguridad.');
    if(!/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(PE32_WORKER_URL))throw new Error('Servicio de inscripción en mantenimiento. Consulta con coordinación.');
    try { fichas = iniciarFichas?.(btnSubmit); } catch { /* Mantener el aviso de texto. */ }
    const respuesta=await fetch(PE32_WORKER_URL+'/inscripcion',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({captcha,inscripcion:{
      p_dispositivo:dispositivo,p_salida_id:salida.id,p_acudiente_nombre:acudienteNombre||'Sin acudiente',
      p_whatsapp:whatsappFinal,p_correo:correo||'',p_participantes:participantesValidos,p_campos_extra:adultExtra,
      p_autorizacion_datos:true,p_acudientes_adicionales:adicionales,p_total_esperado:totalEsperado,
      p_mime:comprobante.mime,p_base64:comprobante.base64
    }}),signal:AbortSignal.timeout(50000)});
    const data=await respuesta.json().catch(()=>null);
    if(!respuesta.ok){const error={context:{status:respuesta.status,json:async()=>data||{}}};let message='No se pudo confirmar la inscripción. Revisa Mis inscripciones antes de repetir el pago.';try{const e=await error.context.json();if(typeof e.error==='string' && e.error.length<=350)message=e.error; if(error.context.status>=500)message='Servicio temporalmente ocupado. Revisa Mis inscripciones antes de volver a pagar o intentar nuevamente.'; if(error.context.status===429)message='Demasiados intentos. Intenta más tarde y revisa Mis inscripciones antes de repetir el pago.';}catch{}throw new Error(message);}
    if(!data?.id)throw new Error('No se pudo comprobar el resultado. Revisa Mis inscripciones antes de intentar nuevamente.');
    // Solo se completa el 100 % si el servidor ya devolvió el identificador.
    try { await fichas?.completar(); } catch { /* El recibo tiene prioridad. */ }
    renderPaymentStep(state,salida,data);
    try {await onRegistrationSuccess();}catch {/* La inscripción ya se guardó. */}
  } catch(err) {
    fichas?.cancelar();
    showFormError(err.message||'No se pudo registrar. Revisa Mis inscripciones antes de intentar nuevamente.');
  } finally {
    void resetCaptcha('inscripcion');
    enviando=false;
    fichas?.cancelar();
    if (btnSubmit) {
      btnSubmit.removeAttribute('aria-busy');
      btnSubmit.textContent = textoOriginal;
      btnSubmit.disabled = !document.getElementById('select-salida-inscripcion')?.value;
    }
  }
}

function renderPaymentStep(state,salida,registro){
  const formWrap=document.getElementById('inscripcion-form-wrapper');
  const pagoWrap=document.getElementById('inscripcion-pago-wrapper');
  formWrap?.classList.add('hidden');pagoWrap?.classList.remove('hidden');
  const free=Number(registro.total_pagar)===0;
  const title=document.querySelector('#inscripcion-pago-wrapper .panel-title');
  const subtitle=document.getElementById('res-subtitulo');
  if(title)title.textContent=free?'¡Inscripción confirmada!':'¡Inscripción y comprobante recibidos!';
  if(subtitle)subtitle.textContent=free?'Tu cupo ha quedado confirmado.':'Tu inscripción se registró correctamente. El administrador verificará el comprobante.';
  const set=(id,text)=>{const el=document.getElementById(id);if(el)el.textContent=text;};
  set('res-actividad',salida.nombre);
  set('res-codigo','');
  const primary=registro.acudiente_nombre&&registro.acudiente_nombre!=='Sin acudiente'?[registro.acudiente_nombre]:[];
  const adults=[...primary,...(registro.acudientes_adicionales||[]).map(a=>a.nombre)];
  set('res-acudiente',adults.join('; '));
  document.getElementById('res-acudiente-row-receipt')?.classList.toggle('hidden',!adults.length || !!salida.incluir_acudientes_lista);
  set('res-participantes',[...(registro.participantes||[]).map(p=>p.nombre+(p.edad==null?'':` (${p.edad} años)`)),...(salida.incluir_acudientes_lista?adults:[])].join('; '));
  set('res-total',free?'$0 COP (Sin costo)':`${formatCOP(registro.total_pagar)} COP`);
  const file=document.getElementById('pe-comprobante-inscripcion');if(file)file.value='';
  void invitacionRecibo(registro.id);
  try { celebrarFichas?.(document.querySelector('#inscripcion-pago-wrapper .card-panel')); } catch { /* El recibo sigue disponible sin confeti. */ }
}

const MAX_ADICIONALES = 9;
function nuevoAcudiente(){ return {nombre:'', whatsapp:'', correo:'', extra:Object.create(null)}; }
function renderAcudientesAdicionales(salida){
  const root=document.getElementById('lista-acudientes-adicionales');
  const add=document.getElementById('btn-add-acudiente');
  if(!root || !add)return;
  root.replaceChildren();
  const enabled=!!salida && salida.requiere_acudiente!==false;
  add.classList.toggle('hidden',!enabled);
  add.disabled=acudientesDraft.length>=MAX_ADICIONALES;
  if(!enabled)return;
  const makeField=(root,labelText,type,value,maxLength,required,onChange)=>{
    const wrap=document.createElement('div');wrap.className='form-group';
    const label=document.createElement('label');label.className='form-label';label.textContent=labelText+(required?' *':'');
    const input=document.createElement('input');input.type=type;input.className='form-control';input.maxLength=maxLength;input.required=required;input.value=value||'';
    input.addEventListener('input',()=>onChange(input.value));label.append(input);wrap.append(label);root.append(wrap);
  };
  acudientesDraft.forEach((a,index)=>{
    const card=document.createElement('div');card.className='pe-guardian-card';
    const head=document.createElement('div');head.className='form-section-head';
    const title=document.createElement('strong');title.textContent=`Participante adicional #${index+1}`;
    const remove=document.createElement('button');remove.type='button';remove.className='btn btn-danger-ghost btn-sm';remove.textContent='Quitar';remove.onclick=()=>{acudientesDraft.splice(index,1);renderAcudientesAdicionales(salida); actualizarCuposFamilia(salida);};head.append(title,remove);card.append(head);
    const fields=document.createElement('div');fields.className='form-grid-2';card.append(fields);
    makeField(fields,'Nombre completo','text',a.nombre,200,true,v=>a.nombre=v);
    for(const f of (salida.campos_acudiente||[]).filter(f=>f.visible!==false))makeField(fields,f.label,'text',a.extra[f.label],2000,!!f.required,v=>a.extra[f.label]=v);
    root.append(card);
  });
}
function validarAcudientesAdicionales(salida){
  if(salida.requiere_acudiente===false)return [];
  return acudientesDraft.map((a,index)=>{
    const nombre=a.nombre.trim(), whatsapp='', correo='';
    if(!nombre||nombre.length>200)throw new Error(`Completa el nombre del participante adicional ${index+1}.`);
    const extra=Object.create(null);
    for(const f of (salida.campos_acudiente||[]).filter(f=>f.visible!==false)){
      const val=String(a.extra[f.label]||'').trim();
      if((f.required&&!val)||val.length>2000)throw new Error(`Revisa el campo ${f.label} del participante adicional ${index+1}.`);
      extra[f.label]=val;
    }
    return {nombre,whatsapp,correo,extra};
  });
}
function mostrarPagoFormulario(state,salida){
  const root=document.getElementById('pe-pago-inscripcion');const file=document.getElementById('pe-comprobante-inscripcion');
  if(!root||!file)return;
  const paid=!!salida&&!salida.es_gratuita&&Number(salida.precio_familia)>0;
  root.classList.toggle('hidden',!paid);file.required=paid;
  if(!paid){file.value='';return;}
  const numero=String(state.config?.nequi_telefono||'').trim();
  const numeroBox=document.getElementById('pe-nequi-numero');
  numeroBox?.classList.toggle('hidden',!/^3\d{9}$/.test(numero));
  document.getElementById('pe-nequi-visible').textContent=numero;
  document.getElementById('pe-nequi-copiar').onclick=async()=>{const aviso=document.getElementById('pe-nequi-aviso');try{await navigator.clipboard.writeText(numero);aviso.textContent='Número copiado.';}catch{aviso.textContent='Selecciona y copia el número mostrado.';}};
  const key=String(state.config?.llave_breb||'').trim();
  const nequi=document.getElementById('nequi-payment-box'),breb=document.getElementById('breb-payment-box');
  const btnN=document.getElementById('elegir-nequi'),btnB=document.getElementById('elegir-breb');
  const img=document.getElementById('nequi-qr-img'),placeholder=document.getElementById('nequi-qr-placeholder');
  const visible=document.getElementById('breb-llave-visible');if(visible)visible.textContent=key;
  if(img){setSafeImage(img,state.config?.qr_nequi_url);placeholder?.classList.toggle('hidden',!!img.getAttribute('src'));img.onerror=()=>{img.classList.add('hidden');placeholder?.classList.remove('hidden');};}
  btnB?.classList.toggle('hidden',!key);
  document.getElementById('selector-medios-pago')?.classList.remove('hidden');
  const select=(method)=>{
    const useB=method==='breb'&&!!key;nequi?.classList.toggle('hidden',useB);breb?.classList.toggle('hidden',!useB);
    for(const [button,active] of [[btnN,!useB],[btnB,useB]]){button?.classList.toggle('btn-primary',active);button?.classList.toggle('btn-outline',!active);button?.setAttribute('aria-pressed',String(active));}
  };
  const preferB=(key&&btnB?.getAttribute('aria-pressed')==='true')||(key&&!img?.getAttribute('src'));
  btnN.onclick=()=>select('nequi');btnB.onclick=()=>select('breb');select(preferB?'breb':'nequi');
  const copy=document.getElementById('btn-copiar-breb');if(copy)copy.onclick=async()=>{try{await navigator.clipboard.writeText(key);copy.textContent='¡Llave copiada!';}catch{window.prompt('Copia la llave Bre-B:',key);}};
}
async function leerComprobante(salida){
  if(salida.es_gratuita||Number(salida.precio_familia)===0)return {mime:null,base64:null};
  const file=document.getElementById('pe-comprobante-inscripcion')?.files?.[0];
  if(!file||file.size<8||file.size>2097152||!['image/png','image/jpeg','application/pdf'].includes(file.type))throw new Error('Adjunta un comprobante PNG, JPG o PDF de hasta 2 MB.');
  const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('No se pudo leer el comprobante.'));r.readAsDataURL(file);});
  return {mime:file.type,base64};
}

function showFormError(msg) {
  const errorBox = document.getElementById('inscripcion-error');
  if (!errorBox) return;
  errorBox.textContent = msg;
  errorBox.classList.remove('hidden');
  errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
}