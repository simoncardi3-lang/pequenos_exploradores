// Widgets separados: nunca reutilizar un token de inscripción en el login.
const sitekey = '0x4AAAAAAGseG9xYfdxGi_Wc';
const adminSitekey = '0x4AAAAAAGvjsxndeglEs4xF';
const widgets = new Map();
async function api(){for(let i=0;i<100;i++){if(window.turnstile?.render)return window.turnstile;await new Promise(r=>setTimeout(r,100));}throw new Error('No se pudo cargar la verificación. Recarga la página.');}
export async function prepararCaptcha(tipo){
 if(widgets.has(tipo))return widgets.get(tipo);
 const pending=(async()=>{const ts=await api();const el=document.getElementById('pe-captcha-'+tipo);if(!el)throw new Error('Verificación no disponible.');return ts.render(el,{sitekey:tipo==='admin'?adminSitekey:sitekey,action:tipo==='admin'?'admin-login':'inscripcion'});})();
 widgets.set(tipo,pending);try{return await pending;}catch(e){widgets.delete(tipo);throw e;}
}
export async function tokenCaptcha(tipo){const id=await prepararCaptcha(tipo);return window.turnstile.getResponse(id);}
export async function resetCaptcha(tipo){if(widgets.has(tipo)){try{window.turnstile.reset(await widgets.get(tipo));}catch{}}}
prepararCaptcha('inscripcion').catch(()=>{});
