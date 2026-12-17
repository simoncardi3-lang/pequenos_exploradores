// ============================================================================
// CLIENTE Y CONSULTAS A SUPABASE — SITIO GENERAL
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js?v=3.3.1';

export const supabase =
  SUPABASE_URL && SUPABASE_ANON_KEY && !SUPABASE_URL.includes('TU_SUPABASE')
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

export async function checkSupabaseConnection() {
  if (!supabase) return false;
  try {
    const { error } = await supabase.from('configuracion').select('id').limit(1);
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Error conectando a Supabase:', err.message);
    return false;
  }
}

let publicPending=null;
let configCache=null;
export function fetchPublicData({fresh=false}={}) {
  if(fresh) return fetchPublicDataInternal(true);
  if(publicPending)return publicPending;
  publicPending=fetchPublicDataInternal(false).finally(()=>{publicPending=null;});
  return publicPending;
}
async function fetchPublicDataInternal(fresh) {
  if (!supabase) {
    return {
      config: {
        nombre_comunidad: 'Pequeños Exploradores',
        whatsapp_admin: '',
        correo_contacto: '',
        qr_nequi_url: '',
        logo_url: ''
      },
      salidas: [],
      cuposMap: new Map()
    };
  }

  const vencimiento = await supabase.rpc('pe_vencer_reservas', {p_salida:null});
  if(vencimiento.error) throw vencimiento.error;
  const [cfgRes, salidasRes, inscRes] = await Promise.all([
    (!fresh && configCache && Date.now()-configCache.time<15000 ? Promise.resolve({data:configCache.data,error:null}) : supabase.from('configuracion').select('id,nombre_comunidad,whatsapp_admin,correo_contacto,qr_nequi_url,politica_datos,logo_url,nequi_telefono,llave_breb').eq('id', 1).maybeSingle()),
    supabase.from('salidas').select('*').order('fecha', { ascending: true }),
    supabase.rpc('obtener_cupos_ocupados')
  ]);

  if (salidasRes.error) throw salidasRes.error;

  const config = cfgRes.data || {
    nombre_comunidad: 'Pequeños Exploradores',
    whatsapp_admin: '',
    correo_contacto: '',
    qr_nequi_url: '',
    logo_url: ''
  };

  const salidas = salidasRes.data || [];
  const cuposMap = new Map();

  salidas.forEach((s) => {
    cuposMap.set(s.id, { reservados: 0, confirmados: 0 });
  });

  if (cfgRes.error) throw cfgRes.error;
  if(fresh || !configCache || Date.now()-configCache.time>=15000)configCache={time:Date.now(),data:cfgRes.data};
  if (inscRes.error) throw inscRes.error;
  for (const row of inscRes.data || []) {
    cuposMap.set(row.salida_id, {reservados: Number(row.cupos_reservados), confirmados: Number(row.cupos_confirmados)});
  }

  return { config, salidas, cuposMap };
}

export function subscribeRealtime(onUpdate) {
  if (!supabase) return null;

  const channel = supabase
    .channel('public-db-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'salidas' },
      () => {
        onUpdate();
      }
    )
    .subscribe();

  return channel;
}