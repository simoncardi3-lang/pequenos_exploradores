import { familyPhase } from './utils.js';
import { supabase } from './supabase.js';
const key='pe-funcional-1-1:'+new URL(supabase.supabaseUrl).hostname;
export function tokenActual(){try{return localStorage.getItem(key)||sessionStorage.getItem(key);}catch{return null;}}
export function tokenRegistro(){let t=tokenActual();if(t)return t;t=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');if(document.getElementById('pe-recordar')?.checked)localStorage.setItem(key,t);else sessionStorage.setItem(key,t);return t;}
export async function historial(){const t=tokenActual();if(!t)return [];const {data,error}=await supabase.rpc('pe_mis_inscripciones',{p_dispositivo:t});if(error)throw error;return data||[];}
export async function olvidar(){const t=tokenActual();if(t){const {error}=await supabase.rpc('pe_olvidar_dispositivo',{p_dispositivo:t});if(error)throw error;}localStorage.removeItem(key);sessionStorage.removeItem(key);}

export function mostrarMisInscripciones(state,refresh){
 const root=document.getElementById('pe-mis-lista'); if(!root)return; root.replaceChildren();
 for(const i of state.misInscripciones||[]){const salida=state.salidas.find(s=>s.id===i.salida_id);const phase=familyPhase(salida,i);if(phase==='hidden')continue;const card=document.createElement('div');card.className='card-panel';const title=document.createElement('h3');title.textContent=state.salidas.find(s=>s.id===i.salida_id)?.nombre||'Actividad';card.append(title);const info=document.createElement('p');info.textContent=(i.participantes||[]).join(', ')+' · '+Number(i.total_pagar||0).toLocaleString('es-CO')+' COP · '+({pendiente_pago:'Pendiente de pago',pago_por_verificar:'Pendiente de verificación',confirmada:'Confirmada',cancelada:'Cancelada'}[i.estado]||i.estado);card.append(info);if(phase==='finished'){const status=document.createElement('p');status.className='pe-salida-realizada';status.textContent='Salida realizada';card.append(status);}
 if(phase==='normal' && ['pendiente_pago','pago_por_verificar','confirmada'].includes(i.estado)) agregarInvitacion(card,i.grupo_whatsapp);
 if(i.estado==='pendiente_pago'){const note=document.createElement('p');note.textContent='Adjunta el comprobante dentro de los 3 días de reserva. Conserva el acceso a este navegador.';const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,application/pdf';file.setAttribute('aria-label','Adjuntar comprobante');const btn=document.createElement('button');btn.type='button';btn.className='btn btn-primary';btn.textContent='Adjuntar comprobante';const msg=document.createElement('p');msg.setAttribute('role','status');btn.onclick=async()=>{const f=file.files[0];if(!f||f.size>2097152||!['image/png','image/jpeg','application/pdf'].includes(f.type)){msg.textContent='Selecciona una imagen PNG/JPG o PDF de hasta 2 MB.';return;}btn.disabled=true;try{const b=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=no;r.readAsDataURL(f);});const {error}=await supabase.rpc('pe_adjuntar_comprobante',{p_id:i.id,p_dispositivo:tokenActual(),p_mime:f.type,p_base64:b});if(error)throw error;msg.textContent='Comprobante recibido.';await refresh();}catch{msg.textContent='No se pudo adjuntar. Revisa si la reserva sigue activa e inténtalo nuevamente.';btn.disabled=false;}};card.append(note,file,btn,msg);}
 root.append(card);}
 if(!root.childElementCount){const empty=document.createElement('p');empty.textContent='No tienes inscripciones recientes en este navegador.';root.append(empty);}
}

function enlaceValido(url){return typeof url==='string' && /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{10,100}$/.test(url);}
function botonGrupo(url){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.className='btn pe-wa-boton';a.textContent='Solicitar ingreso al grupo de WhatsApp';return a;}
export function agregarInvitacion(root,url){
 if(!root || !enlaceValido(url))return;
 const panel=document.createElement('section');panel.className='pe-wa-panel';const h=document.createElement('h3');h.textContent='¡Importante! Únete al grupo de WhatsApp';const nota=document.createElement('p');nota.textContent='Recibe las instrucciones y novedades de la actividad. Coordinación aprobará tu solicitud y, si corresponde, verificará tu pago.';panel.append(h,nota,botonGrupo(url));root.append(panel);
}
function abrirGrupo(url){
 if(!enlaceValido(url))return;
 const anterior=document.getElementById('pe-wa-dialog');if(anterior)return;
 const dialog=document.createElement('dialog');dialog.id='pe-wa-dialog';dialog.className='pe-wa-dialog';dialog.setAttribute('aria-labelledby','pe-wa-titulo');
 const h=document.createElement('h2');h.id='pe-wa-titulo';h.textContent='¡Inscripción registrada!';
 const sub=document.createElement('h3');sub.textContent='¡Solo falta un paso!';
 const nota=document.createElement('p');nota.textContent='Solicita tu ingreso al grupo de WhatsApp para recibir las instrucciones de la actividad.';
 const a=botonGrupo(url);const aviso=document.createElement('p');aviso.textContent='Coordinación aprobará tu solicitud. Si la actividad tiene costo, recuerda realizar el pago.';
 const cerrar=document.createElement('button');cerrar.type='button';cerrar.className='pe-wa-cerrar';cerrar.textContent='Continuar sin ingresar por ahora';cerrar.onclick=()=>dialog.close();a.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.append(h,sub,nota,a,aviso,cerrar);document.body.append(dialog);if(typeof dialog.showModal==='function')dialog.showModal();else dialog.remove();
}
export async function invitacionRecibo(id){
 const root=document.getElementById('pe-grupo-recibo');if(!root)return;root.replaceChildren();
 try{const rows=await historial();const url=rows.find(i=>i.id===id && ['pendiente_pago','pago_por_verificar','confirmada'].includes(i.estado))?.grupo_whatsapp;agregarInvitacion(root,url);if(root.getClientRects().length)abrirGrupo(url);}catch{ /* Disponible al volver a Mis inscripciones. */ }
}
