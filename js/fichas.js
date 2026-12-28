// Animación local. El dibujo nunca envía datos ni decide si el registro tuvo éxito.
function crearDibujo(canvas, width) {
 const c = canvas.getContext('2d');
 if (!c) throw new Error('Canvas no disponible');
 const ratio = Math.min(2, window.devicePixelRatio || 1);
 const unit = Math.min(.702, width / 480);
 const lane = width / unit;
 const mid = lane / 2;
 const scale = unit * ratio;
 canvas.width = Math.ceil(width * ratio);
 canvas.height = Math.ceil(342 * scale);
 const pi=Math.PI, navy='#102b50', tau=2*pi,clamp=v=>Math.min(1,Math.max(0,v)),mix=(a,b,f)=>a+(b-a)*f,seg=(t,a,b)=>clamp((t-a)/(b-a)),smooth=x=>x*x*(3-2*x),ease=x=>1-(1-x)**3;
const colors=[
 ['#ffe87d','#ffbe04','#ed9200','#ae5500'],
 ['#ff6444','#ef1b16','#c60920','#840e28'],
 ['#8ad74f','#12a64a','#008043','#005938'],
 ['#45caff','#0787f9','#0058e7','#0037a4']
];
const starts=[[-36,-36,-.22],[49,-47,.58],[-36,36,-.22],[36,36,-.22]];
function rr(x,y,w,h,r){let p=new Path2D;p.roundRect(x,y,w,h,r);return p}
function paint(p,col){c.fillStyle=col;c.fill(p)}
function line(p,col,w){c.lineWidth=w;c.strokeStyle=col;c.stroke(p)}
function dot(x,y,r,col){c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=col;c.fill()}
function txt(s,x,y,n,col){c.font='700 '+n+'px "DM Sans",system-ui,sans-serif';c.fillStyle=col;c.textBaseline='middle';c.textAlign='center';c.fillText(s,x,y)}
function star(x,y,r,col){c.save();c.translate(x,y);c.scale(r,r);paint(new Path2D('M0 -1 Q.12 -.12 1 0 Q.12 .12 0 1 Q-.12 .12 -1 0 Q-.12 -.12 0 -1'),col);c.restore()}
function shadow(col,blur,y){c.shadowColor=col;c.shadowBlur=blur*scale;c.shadowOffsetY=y*scale}
// Se interpola cada borde para que los salientes encajen al aterrizar.
function piece(i,w,h,f){
 let p=new Path2D(),a=w/2,b=h/2,r=4.5;
 let edges=[[1,1,-1,-1],[1,1,1,-1],[1,-1,0,1],[-1,-1,1,1]][i];
 let end=[[0,1,0,0],[0,1,0,-1],[0,1,0,-1],[0,0,0,-1]][i];
 p.moveTo(-a+r,-b);
 for(let k=0;k<4;k++){
 let d=mix(edges[k],end[k],f),l=k%2?b:a, q=k%2?a:b;
 function pt(x,y){return [[x,-q-y],[q+y,x],[-x,q+y],[-q-y,-x]][k]}
 let s=1-.09*f;
 p.lineTo(...pt(-13*s,0));
 p.bezierCurveTo(...pt(-3*s,0),...pt(-10*s,5*d),...pt(-10*s,10*d));
 p.bezierCurveTo(...pt(-10*s,23*d),...pt(10*s,23*d),...pt(10*s,10*d));
 p.bezierCurveTo(...pt(10*s,5*d),...pt(3*s,0),...pt(13*s,0));
 p.lineTo(...pt(l-r,0));p.quadraticCurveTo(...pt(l,0),...pt(l,-r))
 }
 p.closePath();return p
}
const heart=new Path2D('M0 16 C-4 12 -19 2 -19 -7 C-19 -18 -6 -21 0 -11 C6 -21 19 -18 19 -7 C19 2 4 12 0 16Z');
const leaf=new Path2D('M0 20 Q2 5 -4 -1 C-20 1 -17 -11 -21 -18 C-6 -16 -2 -11 -4 -1 L-14 -11 M0 11 L5 5 C3 -7 16 -7 21 -9 C18 2 15 8 5 5 L15 -4');
function tile(i,x,y,ang,f,size,ghost=false,air=0){
 c.save();c.translate(x,y);c.rotate(ang);c.scale(size,size);
 let w=mix(69,lane/4,f),h=mix(69,80,f),p=piece(i,w,h,f),co=colors[i];
 if(ghost){paint(p,'#edf2f8');line(p,'#dce5ef',1.5);c.restore();return}
 c.save();c.translate(0,mix(4,1,f));shadow('rgba(17,41,74,'+(.19+.14*air)+')',(8+air*7)*(1-f),3+air*5);paint(p,co[3]);c.restore();
 let gr=c.createLinearGradient(-w*.34,-h*.55,w*.22,h*.45);
 gr.addColorStop(0,co[0]);gr.addColorStop(.47,co[1]);gr.addColorStop(1,co[2]);
 paint(p,gr);line(p,'#102b5029',1.35);
 c.save();c.clip(p);
 const gl=c.createLinearGradient(-27,-32,12,27);gl.addColorStop(0,'#ffffffdc');gl.addColorStop(.55,'#ffffff40');gl.addColorStop(1,'#ffffff15');line(p,gl,3.4);
 if(i===1||i===2){c.translate(i===1?5:-1,i===1?4:1);if(i===1)c.scale(.9,.9);c.rotate(i===1?-.14:.17*(1-f));shadow('#ffffff99',5,0);line(i===1?heart:leaf,'#ffffff',3.1)}
 c.restore();c.restore()
}

 function pos(i) {
   const [x,y,angle] = starts[i];
   return [mid + x*.976 + y*.218, 119 + y*.976 - x*.218, angle];
 }
 const track=rr(0,260,lane,80,13);
 const target=i=>(i+.5)*lane/4;
 const pieces=[0,1,2,3];
 const first=.21, flight=.49, step=.59, last=first+3*step+flight;

 return function draw(t) {
   c.setTransform(scale,0,0,scale,0,0);
   c.clearRect(0,0,lane+2,344);
   c.lineCap='round';
   c.lineJoin='round';
   const done=smooth(seg(t,last+.36,last+.66));
   const phase=pieces.map(i=>seg(t-first-i*step,0,flight));
   const count=phase.filter(u=>u>=1).length;
   c.save();
   c.globalAlpha=ease(seg(t,0,.16));
   for (const [dx,y,r,h] of [[-143,81,9,0],[149,152,10,1],[126,50,5,3],[-127,165,4,2]]) {
     star(mid+dx,y,r*(1+.15*Math.sin(t*5+h)),colors[h][1]);
     dot(mid+dx+(h%2?12:-13),y+13,2,'#c8d9ed');
   }
   for (const i of pieces) tile(i,...pos(i),0,1,true);
   for (const i of [0,2,3,1]) {
     const rev=seg(t,2.8+(3-i)*.055,3.09+(3-i)*.055);
     if (phase[i]===0) tile(i,...pos(i),0,1);
     else if (rev>0) {
       c.save();
       c.globalAlpha=ease(rev);
       tile(i,...pos(i),0,.68+.32*ease(rev)+.065*Math.sin(pi*rev));
       c.restore();
     }
   }
   c.restore();

   c.save();
   const sx=1-.035*Math.sin(pi*seg(t,0,.22));
   c.translate(mid,300);
   c.scale(sx,sx);
   c.translate(-mid,-300);
   c.clip(track);
   paint(track,'#e4ecf6');
   for (let i=1;i<=3;i++) {
     const l=new Path2D();
     l.moveTo(i*lane/4,260);l.lineTo(i*lane/4,340);
     line(l,'#fff',2);
   }
   if (t<.2) {
     c.save();
     c.globalAlpha=1-smooth(seg(t,0,.2));
     paint(track,navy);
     txt('Finalizar inscripción',mid,301,27,'#fff');
     c.restore();
   }
   for(const i of pieces) if(phase[i]>=1) tile(i,target(i),300,0,1,1);
   const shine=seg(t,last,last+.5);
   if(shine>0 && shine<1) {
     const x=-50+(lane+150)*shine;
     const g=c.createLinearGradient(x-85,280,x+30,315);
     g.addColorStop(0,'#fff0');g.addColorStop(.5,'#ffffff56');g.addColorStop(1,'#fff0');
     paint(track,g);
   }
   if (done>0) {
     c.save();
     const p=new Path2D();
     p.arc(mid,300,(mid+10)*done,0,tau);
     paint(p,'#087949');
     c.clip(p);
     txt('¡Inscripción enviada!',mid+24,301,25,'white');
     const k=seg(t,last+.54,last+.81);
     c.translate(mid-300,-20);
     c.setLineDash([39*k,50]);
     line(new Path2D('M152 320 l9 9 16 -19'),'white',4);
     c.restore();
   }
   c.restore();

   for(const i of pieces) {
     const u=phase[i],tx=target(i);
     const [x,y,r]=pos(i);
     if(u>0 && u<1) {
       const q=smooth(u),b=Math.sin(pi*u),f=smooth(seg(u,.59,1));
       const tilt=[-.42,.32,-.30,.45][i];
       const X=mix(x,tx,q)+[-36,36,-27,29][i]*b;
       const Y=mix(y,300,u*u)-b*(i<2?37:64);
       tile(i,X,Y,r*(1-q)+tilt*b,f,1+.105*b,false,b);
     }
     const z=seg(t,first+i*step+flight-.036,first+i*step+flight+.27);
     if(z>0 && z<1) {
       c.save();
       c.globalAlpha=1-z;
       for(let j=0;j<6;j++) {
         const angle=-pi*(.11+j*.15),rad=12+42*ease(z);
         const xx=tx+Math.cos(angle)*rad,yy=262+Math.sin(angle)*rad;
         if(j%2) dot(xx,yy,3*(1-z),colors[i][1]);
         else star(xx,yy,7*(1-z),colors[i][1]);
       }
       c.restore();
     }
   }
   return count*25;
 };
}

// Los porcentajes son etapas visuales. La última ficha requiere respuesta válida.
export function iniciarFichas(button) {
 if (!button || document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
     !button.clientWidth || !window.Path2D?.prototype.roundRect) return null;
 const canvas=document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 const label=document.createElement('span');
 label.className='pe-fichas-estado';
 const status=document.getElementById('pe-fichas-aviso');
 const original=button.textContent;
 let draw,frame=0,timer=0,resolveFinish,closed=false,percent=-1;
 let width=0;
 const start=performance.now();
 const waitAt=1.97, pace=1.35, finishAt=3.72;
 let releaseAt=null;

 function close() {
   if (closed) return;
   closed=true;
   cancelAnimationFrame(frame);
   clearTimeout(timer);
   document.removeEventListener('visibilitychange',visibility);
   window.removeEventListener('resize',resize);
   button.classList.remove('pe-fichas-enviando');
   button.textContent=original;
   if(status) status.textContent='';
   resolveFinish?.();
 }
 function visibility() { if(document.hidden) close(); }
 function resize() {
   if(!closed && !frame) frame=requestAnimationFrame(paintFrame);
 }
 function paintFrame(now) {
   frame=0;
   if(closed) return;
   try {
     if (!button.clientWidth || document.hidden) return close();
     if(width!==button.clientWidth) {
       width=button.clientWidth;
       draw=crearDibujo(canvas,width);
     }
     const clock=Math.max(0,(now-start)*pace/1000);
     const t=releaseAt===null ? Math.min(clock,waitAt) : Math.min(clock,waitAt+Math.max(0,now-releaseAt)*pace/1000);
     const next=draw(t);
     if(next!==percent) {
       percent=next;
       const text=percent===100 ? 'Inscripción enviada' : percent===75 ? 'Esperando confirmación' : 'Enviando inscripción';
       label.textContent=text+' · '+percent+' %';
       if(status) status.textContent=label.textContent;
     }
     if(t>=finishAt) return close();
     // En esperas largas la animación descansa y no consume cuadros.
     if(t<waitAt || releaseAt!==null) frame=requestAnimationFrame(paintFrame);
   } catch { close(); }
 }
 try {
   button.classList.add('pe-fichas-enviando');
   button.replaceChildren(canvas,label);
   paintFrame(start);
   if(closed) return null;
   window.addEventListener('resize',resize);
   document.addEventListener('visibilitychange',visibility);
   button.scrollIntoView({block:'nearest',behavior:'instant'});
 } catch { close(); return null; }

 return {
   cancelar:close,
   completar() {
     if(closed) return;
     releaseAt=performance.now();
     return new Promise(resolve=>{
       resolveFinish=resolve;
       // El recibo también debe mostrarse si el navegador suspende los cuadros.
       timer=setTimeout(close,Math.max(0,finishAt*1000/pace-Math.min(releaseAt-start,waitAt*1000/pace))+240);
       if(!frame) frame=requestAnimationFrame(paintFrame);
     });
   }
 };
}


// Estallido breve al mostrar el recibo confirmado por el servidor.
export function celebrarInscripcion(ancla) {
  if (document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const marco = ancla?.getBoundingClientRect?.();
  if (!marco || !marco.width || !marco.height || !window.requestAnimationFrame) return;
  const lienzo = document.createElement('canvas');
  lienzo.className = 'pe-confetti-canvas';
  lienzo.setAttribute('aria-hidden', 'true');
  lienzo.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1200';
  document.body.appendChild(lienzo);
  const ctx = lienzo.getContext('2d');
  if (!ctx) { lienzo.remove(); return; }

  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const ajustar = () => {
    lienzo.width = Math.max(1, Math.round(window.innerWidth * dpr));
    lienzo.height = Math.max(1, Math.round(window.innerHeight * dpr));
  };
  ajustar();
  const paleta = ['#FFC928', '#ED4545', '#45A66A', '#1677E8'];
  const origenX = marco.left + marco.width / 2;
  const origenY = marco.top + Math.min(92, marco.height * .22);
  const piezas = Array.from({ length: 58 }, () => {
    const angulo = -Math.PI / 2 + (Math.random() - .5) * 2.05;
    const impulso = 3.2 + Math.random() * 5.8;
    return {
      x: origenX + (Math.random() - .5) * 28,
      y: origenY + (Math.random() - .5) * 12,
      vx: Math.cos(angulo) * impulso,
      vy: Math.sin(angulo) * impulso - Math.random() * 1.5,
      ancho: 4 + Math.random() * 5,
      alto: 6 + Math.random() * 7,
      giro: Math.random() * Math.PI,
      giroVel: (Math.random() - .5) * .22,
      color: paleta[Math.floor(Math.random() * paleta.length)]
    };
  });
  const inicio = performance.now();
  let raf = 0;
  let cerrado = false;
  let ultimoFrame = inicio;

  const limpiar = () => {
    if (cerrado) return;
    cerrado = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', ajustar);
    document.removeEventListener('visibilitychange', alOcultarse);
    lienzo.remove();
  };
  const alOcultarse = () => { if (document.hidden) limpiar(); };
  window.addEventListener('resize', ajustar);
  document.addEventListener('visibilitychange', alOcultarse);

  const dibujar = (ahora) => {
    if (cerrado) return;
    const transcurrido = ahora - inicio;
    if (transcurrido >= 1450 || document.hidden) { limpiar(); return; }
    const escalaTiempo = Math.min(2, Math.max(.15, (ahora - ultimoFrame) / 16.67));
    ultimoFrame = ahora;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, lienzo.width / dpr, lienzo.height / dpr);
    const desvanecer = Math.max(0, 1 - Math.max(0, transcurrido - 900) / 550);
    for (const pieza of piezas) {
      pieza.x += pieza.vx * escalaTiempo;
      pieza.y += pieza.vy * escalaTiempo;
      pieza.vy += .105 * escalaTiempo;
      pieza.vx *= .994;
      pieza.giro += pieza.giroVel * escalaTiempo;
      ctx.save();
      ctx.globalAlpha = desvanecer;
      ctx.translate(pieza.x, pieza.y);
      ctx.rotate(pieza.giro);
      ctx.fillStyle = pieza.color;
      ctx.fillRect(-pieza.ancho / 2, -pieza.alto / 2, pieza.ancho, pieza.alto);
      ctx.restore();
    }
    raf = requestAnimationFrame(dibujar);
  };
  raf = requestAnimationFrame(dibujar);
}
