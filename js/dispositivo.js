import { salidaFinalizada, ocultarInscripcionRealizada, formatDateES, formatCOP } from './utils.js?v=3.3.1';
import { supabase } from './supabase.js?v=3.3.1';
const key='pe-funcional-1-1:'+new URL(supabase.supabaseUrl).hostname;
export function tokenActual(){try{return localStorage.getItem(key)||sessionStorage.getItem(key);}catch{return null;}}
export function tokenRegistro(){let t=tokenActual();if(t)return t;t=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');if(document.getElementById('pe-recordar')?.checked)localStorage.setItem(key,t);else sessionStorage.setItem(key,t);return t;}
export async function historial(){const t=tokenActual();if(!t)return [];const {data,error}=await supabase.rpc('pe_mis_inscripciones',{p_dispositivo:t});if(error)throw error;return data||[];}
export async function olvidar(){const t=tokenActual();if(t){const {error}=await supabase.rpc('pe_olvidar_dispositivo',{p_dispositivo:t});if(error)throw error;}localStorage.removeItem(key);sessionStorage.removeItem(key);}

function elemento(tag, clase, texto) {
 const el=document.createElement(tag); if(clase)el.className=clase; if(texto!==undefined)el.textContent=texto; return el;
}

function nombresAcudientes(i){
 const principal=typeof i?.acudiente_nombre==='string'?i.acudiente_nombre:(typeof i?.nombre_acudiente==='string'?i.nombre_acudiente:'');
 const adicionales=Array.isArray(i?.acudientes_adicionales)?i.acudientes_adicionales.map(a=>typeof a?.nombre==='string'?a.nombre:''):[];
 return [principal,...adicionales].map(n=>String(n||'').trim()).filter(n=>n && n.toLowerCase()!=='sin acudiente');
}
function nombresParticipantesVisibles(i,salida){
 const menores=Array.isArray(i?.participantes)?i.participantes.map(p=>typeof p==='string'?p:typeof p?.nombre==='string'?p.nombre:'').filter(Boolean):[];
 return salida?.incluir_acudientes_lista?[...menores,...nombresAcudientes(i)]:menores;
}
export function mostrarMisInscripciones(state,refresh){
 const root=document.getElementById('pe-mis-lista'); if(!root)return; root.replaceChildren();
 for(const i of state.misInscripciones||[]){
 const salida=state.salidas.find(s=>s.id===i.salida_id); if(ocultarInscripcionRealizada(i,salida))continue;
 const realizada=salidaFinalizada(salida);
 const card=elemento('article','pe-mi-card');
 const header=elemento('div','pe-mi-header');
 const title=elemento('h3','pe-mi-title',salida?.nombre||'Actividad');
 const estados={pendiente_pago:'Pendiente de pago',pago_por_verificar:'Pago por verificar',confirmada:'Confirmada',cancelada:'Cancelada',reembolsada:'Reembolsada'};
 const badge=elemento('span','pe-mi-estado',realizada&&i.estado==='confirmada'?'Salida realizada':(estados[i.estado]||i.estado||'Estado no disponible'));
 badge.dataset.estado=Object.hasOwn(estados,i.estado)?i.estado:'otro';
 header.append(title,badge); card.append(header);
 const detalles=[salida?.fecha?formatDateES(salida.fecha):'',salida?.hora,salida?.ubicacion].filter(Boolean);
 if(detalles.length)card.append(elemento('p','pe-mi-meta',detalles.join(' · ')));
 const body=elemento('div','pe-mi-body');
 const personas=elemento('div','pe-mi-personas');
 const nombres=nombresParticipantesVisibles(i,salida);
 personas.append(elemento('h4','pe-mi-label',`Participantes (${nombres.length})`));
 if(nombres.length){const lista=elemento('ul','pe-mi-nombres'); for(const nombre of nombres)lista.append(elemento('li','',nombre));personas.append(lista);}else personas.append(elemento('p','pe-mi-meta','Sin participantes disponibles'));
 const total=elemento('div','pe-mi-total');total.append(elemento('h4','pe-mi-label','Total familiar'),elemento('strong','',Number(i.total_pagar||0)===0?'Sin costo':formatCOP(i.total_pagar)+' COP'));
 body.append(personas,total);card.append(body);
 if(!realizada && ['pendiente_pago','pago_por_verificar','confirmada'].includes(i.estado)) agregarInvitacion(card,i.grupo_whatsapp);
 if(i.estado==='pendiente_pago'){const note=document.createElement('p');note.textContent='Inscripción anterior pendiente: adjunta el comprobante antes de que venza tu reserva. Conserva el acceso a este navegador.';const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,application/pdf';file.setAttribute('aria-label','Adjuntar comprobante');const btn=document.createElement('button');btn.type='button';btn.className='btn btn-primary';btn.textContent='Adjuntar comprobante';const msg=document.createElement('p');msg.setAttribute('role','status');btn.onclick=async()=>{const f=file.files[0];if(!f||f.size>2097152||!['image/png','image/jpeg','application/pdf'].includes(f.type)){msg.textContent='Selecciona una imagen PNG/JPG o PDF de hasta 2 MB.';return;}btn.disabled=true;try{const b=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=no;r.readAsDataURL(f);});const {error}=await supabase.rpc('pe_adjuntar_comprobante',{p_id:i.id,p_dispositivo:tokenActual(),p_mime:f.type,p_base64:b});if(error)throw error;msg.textContent='Comprobante recibido.';await refresh();}catch{msg.textContent='No se pudo adjuntar. Revisa si la reserva sigue activa e inténtalo nuevamente.';btn.disabled=false;}};card.append(note,file,btn,msg);}
 root.append(card);}
 if(!root.childElementCount)root.append(elemento('p','pe-mi-empty','No tienes inscripciones visibles en este navegador.'));
}

function enlaceValido(url){return typeof url==='string' && /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{10,100}$/.test(url);}
function botonGrupo(url){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.className='btn pe-wa-boton';a.textContent='Solicitar ingreso a WhatsApp';return a;}
export function agregarInvitacion(root,url){
 if(!root || !enlaceValido(url))return;
 const panel=document.createElement('section');panel.className='pe-wa-panel';const h=document.createElement('h3');h.textContent='Grupo de WhatsApp';const nota=document.createElement('p');nota.textContent='Recibe novedades de la visita. Coordinación aprobará tu solicitud.';panel.append(h,nota,botonGrupo(url));root.append(panel);
}
function abrirGrupo(url){
 if(!enlaceValido(url))return;
 const anterior=document.getElementById('pe-wa-dialog');if(anterior)return;
 const dialog=document.createElement('dialog');dialog.id='pe-wa-dialog';dialog.className='pe-wa-dialog';dialog.setAttribute('aria-labelledby','pe-wa-titulo');
 const h=document.createElement('h2');h.id='pe-wa-titulo';h.textContent='¡Inscripción registrada!';
 const sub=document.createElement('h3');sub.textContent='¡Solo falta un paso!';
 const nota=document.createElement('p');nota.textContent='Solicita tu ingreso al grupo de WhatsApp para recibir las instrucciones de la actividad.';
 const a=botonGrupo(url);const aviso=document.createElement('p');aviso.textContent='Coordinación aprobará tu solicitud y, si corresponde, verificará el comprobante.';
 const cerrar=document.createElement('button');cerrar.type='button';cerrar.className='pe-wa-cerrar';cerrar.textContent='Continuar sin ingresar por ahora';cerrar.onclick=()=>dialog.close();a.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.append(h,sub,nota,a,aviso,cerrar);document.body.append(dialog);if(typeof dialog.showModal==='function')dialog.showModal();else dialog.remove();
}
export async function invitacionRecibo(id){
 const root=document.getElementById('pe-grupo-recibo');if(!root)return;root.replaceChildren();
 try{const rows=await historial();const url=rows.find(i=>i.id===id && ['pendiente_pago','pago_por_verificar','confirmada'].includes(i.estado))?.grupo_whatsapp;agregarInvitacion(root,url);if(root.getClientRects().length)abrirGrupo(url);}catch{ /* Disponible al volver a Mis inscripciones. */ }
}
