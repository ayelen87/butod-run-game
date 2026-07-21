/* ============================================================================
   BUTOD RUN  ·  by Aye Creative Media
   "Catch the Butod" — an endless kampung runner.
   Pure HTML5 / CSS3 / Vanilla JS. No frameworks, no external assets.
   All art is procedurally drawn on canvas; all audio is WebAudio-synthesized.

   STYLE FORMULA (embedded byte-identical in every draw routine):
   Flat vector cartoon with soft two-tone gradients and rounded blobby shapes;
   thick warm dark-brown outlines; fresh tropical greens, wood-browns and
   golden paddy on a soft sky-blue backdrop; cream/light-yellow butod with rosy
   cheeks and big dark eyes; coral-red signal accent on obstacles; bright
   cheerful midday kampung mood, flat ambient light; high contrast, clean
   readable silhouettes, side-view perspective.
   ========================================================================== */
'use strict';

/* roundRect polyfill (older mobile Safari / Firefox safety) */
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, r){
    if (typeof r === 'number') r = {tl:r, tr:r, br:r, bl:r};
    else if (Array.isArray(r)) r = {tl:r[0], tr:r[1]||r[0], br:r[2]||r[0], bl:r[3]||r[1]||r[0]};
    else r = {tl:0, tr:0, br:0, bl:0};
    const m = Math.min(Math.abs(w), Math.abs(h)) / 2;
    const tl=Math.min(r.tl,m), tr=Math.min(r.tr,m), br=Math.min(r.br,m), bl=Math.min(r.bl,m);
    this.moveTo(x+tl, y);
    this.lineTo(x+w-tr, y); this.arcTo(x+w, y, x+w, y+tr, tr);
    this.lineTo(x+w, y+h-br); this.arcTo(x+w, y+h, x+w-br, y+h, br);
    this.lineTo(x+bl, y+h); this.arcTo(x, y+h, x, y+h-bl, bl);
    this.lineTo(x, y+tl); this.arcTo(x, y, x+tl, y, tl);
    return this;
  };
}

/* ---- All player-visible strings in one place (i18n-ready) ---------------- */
const STR = {
  scoreLabel:'SCORE', bestLabel:'BEST', distUnit:'m',
};

/* ---- Palette (FORMULA colours) ------------------------------------------ */
const COL = {
  skyTop:'#bdeaff', skyBot:'#8fd3f0', sun:'#fff4c2',
  hill:'#9bd98a', hillD:'#7bc06b', hill2:'#7bc86c', hill2D:'#5aa551',
  grass:'#7bc86c', grassD:'#4f9e4a', dirt:'#caa06a', dirtD:'#a87c47',
  wood:'#a06a3e', woodD:'#6b4324', leafG:'#4f9e4a', trunk:'#8a5a36',
  banana:'#6bbf4d', paddy:'#e6c84e', paddyD:'#c9a93a',
  cream:'#fff3cf', butter:'#ffd95e', cheek:'#ff9a8a',
  ink:'#3a2417', coral:'#ff6b5e', coralD:'#d8463a', cloud:'#ffffff',
  rock:'#9a9387', rockD:'#736c61', mud:'#6e4a2e', mudD:'#4f3320',
  chicken:'#fffaf0', chickenD:'#e6dcc8',
};

/* ---- Seeded RNG (mulberry32) — deterministic sim ------------------------- */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
let rng = mulberry32(12345);

/* ---- Canvas / DPR -------------------------------------------------------- */
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let VW = 0, VH = 0, DPR = 1, GROUND_Y = 0;
const DPR_CAP = 2.0;
function resize(){
  DPR = Math.min(window.devicePixelRatio || 1, DPR_CAP);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = Math.round(VW * DPR); canvas.height = Math.round(VH * DPR);
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
  GROUND_Y = VH * 0.80;           // ground line
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
resize();

/* ---- Game constants ------------------------------------------------------ */
const STEP = 1000/60;             // fixed timestep ms
const GRAVITY = 2400;             // px/s^2
const JUMP_V  = 780;              // normal jump impulse (px/s)
const JUMP_V_HI = 1040;           // higher jump impulse
const BASE_SPEED = 320;           // starting world speed px/s
const MAX_SPEED  = 720;           // cap
const SPEED_RAMP = 9;             // px/s added per second of play (eased below)
const DOUBLE_MS = 250;            // double-tap window
const BUTOD_X = () => VW * 0.22;  // fixed horizontal position
const BUTOD_R = () => Math.max(20, Math.min(VW,VH) * 0.045); // body radius

/* ---- State --------------------------------------------------------------- */
const GS = { MENU:'menu', PLAY:'play', PAUSE:'pause', OVER:'over' };
let state = GS.MENU;

const player = { y:0, vy:0, onGround:true, run:0, squish:0, dead:false };
let obstacles = [];               // pooled-ish array of active obstacles
let clouds = [];
let grassTufts = [];              // foreground decor positions (parallax)
let scrollFast=0, scrollMed=0, scrollSlow=0, scrollSky=0;
let speed = BASE_SPEED;
let distM = 0;                    // metres
let score = 0;                    // points (distance/4 + obstacle clears)
let best = 0;
let spawnTimer = 0;
let nextGap = 0;
let elapsed = 0;                  // seconds played this run
let pendingJump = null;           // queued jump request from input

/* ---- Obstacle blueprints (FORMULA-styled silhouettes) -------------------- */
/* Each: w,h footprint + a draw(ctx,x,baseY,t). Hitbox is forgiving (inset). */
const OBS_TYPES = ['fence','rock','log','crate','chicken','mud'];
function obstacleDims(type){
  const u = Math.max(18, Math.min(VW,VH)*0.042); // base unit
  switch(type){
    case 'fence':   return {w:u*1.5, h:u*1.7};
    case 'rock':    return {w:u*1.4, h:u*1.1};
    case 'log':     return {w:u*2.6, h:u*1.0};
    case 'crate':   return {w:u*1.5, h:u*1.5};
    case 'chicken': return {w:u*1.5, h:u*1.5};
    case 'mud':     return {w:u*3.0, h:u*0.34}; // flat hazard
  }
}

/* ============================================================================
   AUDIO  —  WebAudio synthesized (no files). Mute toggle. BG music loop.
   ========================================================================== */
const Audio_ = (() => {
  let ac=null, master=null, muted=false, musicTimer=null, musicOn=false;
  function ensure(){
    if(ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
  }
  function resume(){ ensure(); if(ac && ac.state==='suspended') ac.resume(); }
  function blip(freq, dur, type='sine', vol=0.4, slideTo=null){
    if(!ac || muted) return;
    const o=ac.createOscillator(), g=ac.createGain();
    o.type=type; o.frequency.value=freq;
    if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime+dur);
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(vol, ac.currentTime+0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime+dur);
    o.connect(g); g.connect(master); o.start(); o.stop(ac.currentTime+dur+0.02);
  }
  const sfx = {
    jump:   ()=>blip(440,0.16,'square',0.25,760),
    double: ()=>{blip(560,0.14,'square',0.22,880); setTimeout(()=>blip(820,0.12,'square',0.2,1100),60);},
    point:  ()=>{blip(880,0.09,'sine',0.3,1320);},
    over:   ()=>{blip(420,0.5,'sawtooth',0.3,90);},
    click:  ()=>blip(660,0.05,'triangle',0.25),
  };
  /* Light major-pentatonic kampung-ish loop */
  const SCALE=[523.25,587.33,659.25,783.99,880.0]; let step=0;
  function startMusic(){
    if(!ac || musicOn || muted) return; musicOn=true;
    const beat=()=>{
      if(!musicOn) return;
      const n=SCALE[(step*3)%SCALE.length];
      const o=ac.createOscillator(), g=ac.createGain();
      o.type='triangle'; o.frequency.value=n*(step%8<4?1:0.5);
      g.gain.setValueAtTime(0.0001,ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.06,ac.currentTime+0.04);
      g.gain.exponentialRampToValueAtTime(0.0001,ac.currentTime+0.34);
      o.connect(g); g.connect(master); o.start(); o.stop(ac.currentTime+0.36);
      step++; musicTimer=setTimeout(beat,300);
    };
    beat();
  }
  function stopMusic(){ musicOn=false; if(musicTimer) clearTimeout(musicTimer); }
  function setMuted(m){ muted=m; if(master) master.gain.value = m?0:0.5;
    if(m) stopMusic(); }
  return { resume, sfx, startMusic, stopMusic,
    toggleMute:()=>{ setMuted(!muted); return muted; }, isMuted:()=>muted };
})();

/* ============================================================================
   INPUT  —  tap / click / Space (jump) · double = higher jump · ESC pause
   ========================================================================== */
let lastJumpTap = -9999;
function requestJump(){
  Audio_.resume();
  if(state===GS.MENU){ startGame(); return; }
  if(state===GS.OVER || state===GS.PAUSE) return;
  if(state!==GS.PLAY) return;
  const now = performance.now();
  const isDouble = (now - lastJumpTap) < DOUBLE_MS;
  lastJumpTap = now;
  pendingJump = isDouble ? 'high' : 'normal';
}
/* Keyboard: physical codes */
window.addEventListener('keydown', (e)=>{
  if(e.code==='Space'){ e.preventDefault(); requestJump(); }
  else if(e.code==='Escape'){ if(state===GS.PLAY) pauseGame(); else if(state===GS.PAUSE) resumeGame(); }
});
/* Pointer (covers mouse + touch). Ignore taps on UI buttons/inputs. */
function onPointer(e){
  const t = e.target;
  if(t && (t.closest('button') || t.closest('input') || t.closest('.panel') && state!==GS.PLAY)) return;
  e.preventDefault();
  requestJump();
}
canvas.addEventListener('pointerdown', onPointer);
/* Start screen: tapping anywhere starts */
document.getElementById('start').addEventListener('pointerdown',(e)=>{
  if(e.target.closest('button') || e.target.closest('input')) return; Audio_.resume(); startGame();
});

/* ============================================================================
   WORLD SETUP / RESET
   ========================================================================== */
function initDecor(){
  clouds.length=0;
  for(let i=0;i<5;i++) clouds.push({x:rng()*VW, y:VH*(0.08+rng()*0.22), s:0.7+rng()*0.7});
  grassTufts.length=0;
  for(let i=0;i<14;i++) grassTufts.push({x:rng()*VW, h:6+rng()*8});
}
function resetRun(){
  rng = mulberry32(0x9e37 ^ (Date.now()&0xffff)); // fresh seed per run, deterministic within run
  obstacles.length=0;
  player.y=0; player.vy=0; player.onGround=true; player.run=0; player.squish=0; player.dead=false;
  speed=BASE_SPEED; distM=0; score=0; elapsed=0; spawnTimer=0;
  nextGap = 0.7; pendingJump=null; lastJumpTap=-9999;
  scrollFast=scrollMed=scrollSlow=scrollSky=0;
  initDecor();
}

/* ---- Difficulty: smooth eased ramp (speed + spawn frequency) ------------- */
function currentSpeed(){
  // ease-out toward MAX_SPEED over ~70s
  const k = 1 - Math.exp(-elapsed/26);
  return BASE_SPEED + (MAX_SPEED-BASE_SPEED)*k;
}
function fairGapSeconds(){
  // Min gap so a single NORMAL jump always clears: air time ~ 2*JUMP_V/GRAVITY.
  const airTime = (2*JUMP_V)/GRAVITY;            // ~0.65s
  const minClear = airTime*0.95 + 0.18;          // safety margin
  // As difficulty rises, gaps shrink toward minClear but never below it.
  const k = 1 - Math.exp(-elapsed/30);
  const maxGap = 1.55 - 0.35*k;                  // early = roomy
  const lo = Math.max(minClear, 0.62);
  return lo + rng()*(maxGap-lo);
}

/* ============================================================================
   SIMULATION  (fixed timestep, deterministic)
   ========================================================================== */
function update(dtMs){
  if(state!==GS.PLAY) return;
  const dt = dtMs/1000;
  elapsed += dt;
  speed = currentSpeed();

  // distance & score
  const dpx = speed*dt;
  distM += dpx/40;                         // ~40px per metre
  score = Math.floor(distM/2);             // distance contributes to score

  // parallax scroll accumulators
  scrollFast += dpx;
  scrollMed  += dpx*0.5;
  scrollSlow += dpx*0.22;
  scrollSky  += dpx*0.06;

  // player physics
  if(pendingJump){
    if(player.onGround){
      player.vy = (pendingJump==='high')? -JUMP_V_HI : -JUMP_V;
      player.onGround=false;
      player.squish = 1;
      (pendingJump==='high')? Audio_.sfx.double() : Audio_.sfx.jump();
    }
    pendingJump=null;
  }
  if(!player.onGround){
    player.vy += GRAVITY*dt;
    player.y  += player.vy*dt;
    if(player.y >= 0){ player.y=0; player.vy=0; player.onGround=true; player.squish=1; }
  }
  if(player.squish>0) player.squish = Math.max(0, player.squish - dt*4.5);
  player.run += dpx*0.05;                  // run-cycle phase

  // clouds drift
  for(const c of clouds){ c.x -= dpx*0.05*c.s; if(c.x < -140) { c.x = VW+rng()*80; c.y=VH*(0.08+rng()*0.22);} }
  for(const g of grassTufts){ g.x -= dpx; if(g.x < -10){ g.x += VW + rng()*40; g.h=6+rng()*8; } }

  // spawn obstacles with FAIR spacing
  spawnTimer += dt;
  if(spawnTimer >= nextGap){
    spawnTimer = 0;
    nextGap = fairGapSeconds();
    spawnObstacle();
  }

  // move + cull obstacles, detect pass / collision
  const px = BUTOD_X(), pr = BUTOD_R();
  for(let i=obstacles.length-1;i>=0;i--){
    const o = obstacles[i];
    o.x -= dpx; o.t += dt;
    // score on pass
    if(!o.passed && o.x + o.w < px){ o.passed=true; score += 1; Audio_.sfx.point(); }
    // collision (forgiving hitboxes)
    if(collide(px,pr,o)){ die(); return; }
    if(o.x + o.w < -40) obstacles.splice(i,1);
  }
}

function spawnObstacle(){
  const type = OBS_TYPES[(rng()*OBS_TYPES.length)|0];
  const d = obstacleDims(type);
  obstacles.push({ type, x: VW + 30, w:d.w, h:d.h, t:0, passed:false });
}

/* Forgiving collision: circle (butod) vs obstacle box, inset for fairness. */
function collide(px,pr,o){
  const baseY = GROUND_Y;
  const bx = BUTOD_X();
  const by = baseY + player.y - pr;                 // butod centre y
  // obstacle box (mud is a flat ground hazard)
  let ox=o.x, oy, ow=o.w, oh=o.h;
  const inset = Math.min(o.w,o.h)*0.18;
  if(o.type==='mud'){ oy = baseY - o.h; }
  else { oy = baseY - o.h; }
  ox+=inset; ow-=inset*2; oy+=inset; oh-=inset*2;
  // closest point on box to butod centre
  const cx = Math.max(ox, Math.min(bx, ox+ow));
  const cy = Math.max(oy, Math.min(by, oy+oh));
  const dx = bx-cx, dy = by-cy;
  return (dx*dx+dy*dy) < (pr*0.82)*(pr*0.82);
}

function die(){
  player.dead = true;
  Audio_.sfx.over(); Audio_.stopMusic();
  best = Math.max(best, score);
  saveBest(best);
  recordScore(currentPlayerName, score, Math.floor(distM));
  state = GS.OVER;
  showGameOver();
}

/* ============================================================================
   RENDER  —  procedural FORMULA art
   ========================================================================== */
function lineSetup(){ ctx.lineJoin='round'; ctx.lineCap='round'; }

function drawSky(){
  const g = ctx.createLinearGradient(0,0,0,GROUND_Y);
  g.addColorStop(0,COL.skyTop); g.addColorStop(1,COL.skyBot);
  ctx.fillStyle=g; ctx.fillRect(0,0,VW,GROUND_Y);
  // sun glow
  ctx.save();
  const sx=VW*0.82, sy=VH*0.16, sr=VH*0.10;
  const sg=ctx.createRadialGradient(sx,sy,0,sx,sy,sr*2.4);
  sg.addColorStop(0,'rgba(255,244,194,.95)'); sg.addColorStop(1,'rgba(255,244,194,0)');
  ctx.fillStyle=sg; ctx.beginPath(); ctx.arc(sx,sy,sr*2.4,0,7); ctx.fill();
  ctx.fillStyle=COL.sun; ctx.beginPath(); ctx.arc(sx,sy,sr,0,7); ctx.fill();
  ctx.restore();
}

function drawClouds(){
  ctx.fillStyle=COL.cloud;
  for(const c of clouds){
    const s=c.s; ctx.save(); ctx.globalAlpha=0.92; ctx.translate(c.x,c.y);
    ctx.beginPath();
    ctx.arc(0,0,18*s,0,7); ctx.arc(22*s,4*s,22*s,0,7); ctx.arc(46*s,0,16*s,0,7);
    ctx.arc(22*s,-12*s,16*s,0,7);
    ctx.fill(); ctx.restore();
  }
}

/* Far rolling hills (slow parallax) */
function drawHills(){
  const off = scrollSlow % VW;
  drawHillBand(GROUND_Y-VH*0.10, VH*0.14, COL.hill2, off*0.6, 1.0);
  drawHillBand(GROUND_Y-VH*0.02, VH*0.10, COL.hill,  off,     1.4);
}
function drawHillBand(topY,amp,color,off,freq){
  ctx.fillStyle=color; ctx.beginPath(); ctx.moveTo(0,GROUND_Y);
  for(let x=0;x<=VW+20;x+=20){
    const y = topY + Math.sin((x+off)/(120/freq))*amp*0.4;
    ctx.lineTo(x,y);
  }
  ctx.lineTo(VW,GROUND_Y); ctx.closePath(); ctx.fill();
}

/* Mid layer: kampung houses + coconut / banana trees (medium parallax) */
function drawKampung(){
  const spacing = Math.max(260, VW*0.5);
  const off = scrollMed % spacing;
  for(let i=-1;i<=Math.ceil(VW/spacing)+1;i++){
    const x = i*spacing - off;
    if((i+ ((scrollMed/spacing)|0)) % 2 === 0) drawHouse(x, GROUND_Y-VH*0.015);
    else drawCoconut(x+spacing*0.3, GROUND_Y-VH*0.01);
    drawBanana(x+spacing*0.66, GROUND_Y-VH*0.01);
  }
}
function drawHouse(bx, by){
  const s = Math.max(60, VW*0.09);
  ctx.save(); ctx.translate(bx,by); lineSetup();
  ctx.lineWidth=Math.max(2,s*0.05); ctx.strokeStyle=COL.woodD;
  // stilts
  ctx.fillStyle=COL.trunk;
  for(const sx of [-s*0.35,s*0.35]){ ctx.fillRect(sx-3, -s*0.35, 6, s*0.35); }
  // body
  ctx.fillStyle=COL.wood; ctx.beginPath();
  ctx.rect(-s*0.5,-s*0.85,s,s*0.5); ctx.fill(); ctx.stroke();
  // roof
  ctx.fillStyle=COL.coralD; ctx.beginPath();
  ctx.moveTo(-s*0.62,-s*0.85); ctx.lineTo(0,-s*1.2); ctx.lineTo(s*0.62,-s*0.85); ctx.closePath();
  ctx.fill(); ctx.stroke();
  // door
  ctx.fillStyle=COL.woodD; ctx.fillRect(-s*0.1,-s*0.6,s*0.2,s*0.25);
  ctx.restore();
}
function drawCoconut(bx,by){
  const s=Math.max(70,VW*0.1);
  ctx.save(); ctx.translate(bx,by); lineSetup(); ctx.lineWidth=Math.max(2,s*0.04);
  ctx.strokeStyle=COL.trunk; ctx.fillStyle=COL.trunk;
  ctx.beginPath(); ctx.moveTo(0,0); ctx.quadraticCurveTo(s*0.06,-s*0.6,-s*0.05,-s*1.0); ctx.lineWidth=s*0.1; ctx.stroke();
  ctx.fillStyle=COL.leafG;
  for(let a=-2;a<=2;a++){ ctx.save(); ctx.translate(-s*0.05,-s*1.0); ctx.rotate(a*0.5);
    ctx.beginPath(); ctx.ellipse(s*0.28,0,s*0.32,s*0.09,0,0,7); ctx.fill(); ctx.restore(); }
  ctx.restore();
}
function drawBanana(bx,by){
  const s=Math.max(48,VW*0.07);
  ctx.save(); ctx.translate(bx,by); lineSetup();
  ctx.fillStyle=COL.trunk; ctx.fillRect(-s*0.05,-s*0.55,s*0.1,s*0.55);
  ctx.fillStyle=COL.banana;
  for(let a=-2;a<=2;a++){ ctx.save(); ctx.translate(0,-s*0.55); ctx.rotate(a*0.42);
    ctx.beginPath(); ctx.ellipse(0,-s*0.28,s*0.13,s*0.34,0,0,7); ctx.fill(); ctx.restore(); }
  ctx.restore();
}

/* Paddy + ground (fast parallax) */
function drawGround(){
  // paddy strip just above ground
  ctx.fillStyle=COL.paddy; ctx.fillRect(0,GROUND_Y-VH*0.03,VW,VH*0.03);
  ctx.strokeStyle=COL.paddyD; ctx.lineWidth=2;
  const po = scrollFast%24;
  ctx.beginPath();
  for(let x=-po;x<VW;x+=24){ ctx.moveTo(x,GROUND_Y-VH*0.03); ctx.lineTo(x+8,GROUND_Y); }
  ctx.stroke();
  // dirt path
  const g=ctx.createLinearGradient(0,GROUND_Y,0,VH);
  g.addColorStop(0,COL.dirt); g.addColorStop(1,COL.dirtD);
  ctx.fillStyle=g; ctx.fillRect(0,GROUND_Y,VW,VH-GROUND_Y);
  // grass edge
  ctx.fillStyle=COL.grassD;
  const o=scrollFast%16;
  ctx.beginPath(); ctx.moveTo(0,GROUND_Y);
  for(let x=-o;x<=VW+16;x+=16){ ctx.lineTo(x+8,GROUND_Y-7); ctx.lineTo(x+16,GROUND_Y); }
  ctx.lineTo(VW,GROUND_Y+6); ctx.lineTo(0,GROUND_Y+6); ctx.closePath(); ctx.fill();
  // foreground grass tufts
  ctx.strokeStyle=COL.grass; ctx.lineWidth=3;
  for(const t of grassTufts){ ctx.beginPath();
    ctx.moveTo(t.x,GROUND_Y+4); ctx.lineTo(t.x-3,GROUND_Y+4-t.h);
    ctx.moveTo(t.x,GROUND_Y+4); ctx.lineTo(t.x+3,GROUND_Y+4-t.h); ctx.stroke(); }
}

/* ---- The BUTOD mascot (title-art bean runner) ----
   Single tilted cream->butter bean body leaning into the run, two stubby arms
   (one forward / one back), two simple legs mid-stride, a curled segment tucked
   at the front-bottom, cute face high on the bean, coral speed dashes. */
function drawButod(){
  const x=BUTOD_X(), r=BUTOD_R();
  const baseY=GROUND_Y + player.y;
  const sq = player.squish;
  const air = !player.onGround;
  const sx = air ? 0.95 : (1 + sq*0.18);
  const sy = air ? 1.09 : (1 - sq*0.18);
  const ph = player.run;
  const bob = air ? 0 : Math.sin(ph*2)* r*0.05;
  ctx.save(); ctx.translate(x, baseY - r + bob); lineSetup();

  // shadow
  ctx.save(); ctx.globalAlpha=0.18; ctx.fillStyle='#000';
  ctx.beginPath(); ctx.ellipse(0, r*1.10 - bob, r*0.95*(air?0.6:1), r*0.24, 0,0,7); ctx.fill(); ctx.restore();

  // forward lean into the run; near-upright in the air
  ctx.rotate(air ? -0.03 : 0.20);

  const ink=COL.ink;
  ctx.strokeStyle=ink; ctx.lineCap='round'; ctx.lineJoin='round';

  // stride values: arms & legs in opposite phase
  const sA = air ?  0.7 : Math.sin(ph*2);          // front side
  const sB = air ? -0.5 : Math.sin(ph*2+Math.PI);  // back side

  /* ===== BACK arm (stubby, behind body) ===== */
  stubLimb(-r*0.42*sx, -r*0.02*sy, -2.45 + sB*0.45, r*0.46, r*0.115);
  /* ===== BACK leg (stubby) ===== */
  stubLimb(-r*0.16*sx, r*0.70*sy, 1.62 + sB*0.55, r*0.50, r*0.125, true);

  /* ===== Main BEAN body (tilted egg, cream->butter) ===== */
  const bg=ctx.createLinearGradient(0,-r*0.95*sy,0,r*0.95*sy);
  bg.addColorStop(0,'#fffae8'); bg.addColorStop(0.55,COL.cream); bg.addColorStop(1,COL.butter);
  ctx.fillStyle=bg; ctx.strokeStyle=ink; ctx.lineWidth=Math.max(2.9,r*0.12);
  ctx.save(); ctx.rotate(-0.16);
  ctx.beginPath(); ctx.ellipse(0,0, r*0.84*sx, r*1.02*sy, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.restore();

  /* ===== Curled segment tucked at the front-bottom ===== */
  ctx.save();
  ctx.fillStyle=COL.butter; ctx.strokeStyle=ink; ctx.lineWidth=Math.max(2.5,r*0.10);
  ctx.beginPath(); ctx.ellipse(-r*0.30*sx, r*0.74*sy, r*0.36*sx, r*0.30*sy, -0.35, 0, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-r*0.54*sx, r*0.66*sy, r*0.21*sx, r*0.19*sy, -0.55, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle='rgba(120,80,30,.45)'; ctx.lineWidth=Math.max(1.6,r*0.05);
  ctx.beginPath(); ctx.ellipse(-r*0.30*sx, r*0.74*sy, r*0.17, r*0.22*sy, -0.35, -1.1, 1.1); ctx.stroke();
  ctx.restore();

  /* ===== glossy highlight on the bean ===== */
  ctx.save(); ctx.globalAlpha=0.7; ctx.fillStyle='#ffffff';
  ctx.beginPath(); ctx.ellipse(-r*0.18*sx, -r*0.52*sy, r*0.19*sx, r*0.12*sy, -0.45, 0, 7); ctx.fill(); ctx.restore();

  /* ===== FRONT leg (in front of body) ===== */
  stubLimb(r*0.22*sx, r*0.72*sy, 1.50 + sA*0.6, r*0.52, r*0.13, true);
  /* ===== FRONT arm (reaching forward) ===== */
  stubLimb(r*0.46*sx, -r*0.02*sy, -0.55 + sA*0.55, r*0.48, r*0.12);

  /* ===== FACE high on the bean ===== */
  const look = air? -r*0.05 : 0;
  const fy = -r*0.28*sy;
  // cheeks
  ctx.fillStyle=COL.cheek; ctx.globalAlpha=0.85;
  ctx.beginPath(); ctx.arc(-r*0.34*sx, fy+r*0.18*sy, r*0.13,0,7); ctx.fill();
  ctx.beginPath(); ctx.arc( r*0.34*sx, fy+r*0.18*sy, r*0.13,0,7); ctx.fill();
  ctx.globalAlpha=1;
  // eyes
  ctx.fillStyle=ink;
  ctx.beginPath(); ctx.ellipse(-r*0.24*sx, fy+look, r*0.14, r*0.185, 0,0,7); ctx.fill();
  ctx.beginPath(); ctx.ellipse( r*0.24*sx, fy+look, r*0.14, r*0.185, 0,0,7); ctx.fill();
  // sparkles
  ctx.fillStyle='#ffffff';
  ctx.beginPath(); ctx.arc(-r*0.18*sx, fy-r*0.06*sy+look, r*0.05,0,7); ctx.fill();
  ctx.beginPath(); ctx.arc( r*0.30*sx, fy-r*0.06*sy+look, r*0.05,0,7); ctx.fill();
  // smile
  ctx.strokeStyle=ink; ctx.lineWidth=Math.max(2,r*0.078); ctx.lineCap='round';
  ctx.beginPath(); ctx.arc(0, fy+r*0.18*sy, r*0.15, 0.28, Math.PI-0.28); ctx.stroke();

  /* ===== speed dashes floating above & ahead of the head (running only) ===== */
  if(!air){
    ctx.strokeStyle=COL.coral; ctx.lineWidth=Math.max(2.5,r*0.11);
    ctx.globalAlpha = 0.5 + 0.5*Math.abs(Math.sin(ph));
    const dashes=[
      {x:r*0.58, y:-r*1.16, len:r*0.30, a:-0.12},
      {x:r*0.86, y:-r*0.98, len:r*0.34, a:-0.08},
      {x:r*0.66, y:-r*0.80, len:r*0.26, a:-0.16},
    ];
    for(const d of dashes){ ctx.beginPath(); ctx.moveTo(d.x,d.y);
      ctx.lineTo(d.x+Math.cos(d.a)*d.len, d.y+Math.sin(d.a)*d.len); ctx.stroke(); }
    ctx.globalAlpha=1;
  }

  ctx.restore();
}

/* A stubby cream limb: thick rounded capsule from (ax,ay) at angle `ang`,
   length `len`, radius `rad`, with a little rounded hand/foot at the tip. */
function stubLimb(ax, ay, ang, len, rad, foot){
  const ex = ax + Math.cos(ang)*len;
  const ey = ay + Math.sin(ang)*len;
  ctx.save(); ctx.fillStyle=COL.cream; ctx.strokeStyle=COL.ink; ctx.lineWidth=Math.max(2.4,BUTOD_R()*0.09);
  capsule(ax,ay,ex,ey,rad); ctx.fill(); ctx.stroke();
  if(foot){
    ctx.beginPath(); ctx.ellipse(ex+len*0.10, ey, rad*1.7, rad*1.05, 0, 0,7); ctx.fill(); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(ex, ey, rad*1.2, 0,7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/* Draw a thick rounded capsule from (x1,y1) to (x2,y2) of radius `rad`,
   cream fill + dark-brown outline (matches the mascot's chunky limb style). */
function capsule(x1,y1,x2,y2,rad){
  const dx=x2-x1, dy=y2-y1, L=Math.hypot(dx,dy)||0.0001;
  const nx=-dy/L*rad, ny=dx/L*rad;            // perpendicular offset
  ctx.beginPath();
  ctx.moveTo(x1+nx,y1+ny);
  ctx.lineTo(x2+nx,y2+ny);
  ctx.arc(x2,y2,rad, Math.atan2(ny,nx), Math.atan2(-ny,-nx), false);
  ctx.lineTo(x1-nx,y1-ny);
  ctx.arc(x1,y1,rad, Math.atan2(-ny,-nx), Math.atan2(ny,nx), false);
  ctx.closePath();
}

/* ---- Obstacles draw ------------------------------------------------------ */
function drawObstacle(o){
  const baseY=GROUND_Y; lineSetup();
  ctx.save(); ctx.translate(o.x, baseY); ctx.lineWidth=Math.max(2.5,o.h*0.06); ctx.strokeStyle=COL.woodD;
  switch(o.type){
    case 'fence': {
      ctx.fillStyle=COL.butter;
      for(let i=0;i<3;i++){ const px=i*(o.w/3);
        ctx.beginPath(); ctx.roundRect(px, -o.h, o.w/3*0.62, o.h, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle=COL.coral; ctx.beginPath(); ctx.arc(px+o.w/3*0.31,-o.h,o.w/3*0.31,Math.PI,0); ctx.fill(); ctx.fillStyle=COL.butter;
      }
      ctx.strokeStyle=COL.woodD; ctx.beginPath(); ctx.moveTo(0,-o.h*0.55); ctx.lineTo(o.w,-o.h*0.55); ctx.stroke();
      break;
    }
    case 'rock': {
      const g=ctx.createLinearGradient(0,-o.h,0,0); g.addColorStop(0,COL.rock); g.addColorStop(1,COL.rockD);
      ctx.fillStyle=g; ctx.beginPath();
      ctx.moveTo(0,0); ctx.lineTo(o.w*0.15,-o.h*0.7); ctx.lineTo(o.w*0.5,-o.h);
      ctx.lineTo(o.w*0.85,-o.h*0.65); ctx.lineTo(o.w,0); ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    }
    case 'log': {
      ctx.fillStyle=COL.wood; ctx.beginPath(); ctx.roundRect(0,-o.h,o.w,o.h,o.h*0.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle=COL.dirt; ctx.beginPath(); ctx.ellipse(o.w,-o.h*0.5,o.h*0.34,o.h*0.5,0,0,7); ctx.fill(); ctx.stroke();
      ctx.strokeStyle=COL.woodD; ctx.beginPath(); ctx.ellipse(o.w,-o.h*0.5,o.h*0.16,o.h*0.26,0,0,7); ctx.stroke();
      break;
    }
    case 'crate': {
      ctx.fillStyle=COL.wood; ctx.beginPath(); ctx.roundRect(0,-o.h,o.w,o.h,6); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0,-o.h); ctx.lineTo(o.w,0); ctx.moveTo(o.w,-o.h); ctx.lineTo(0,0); ctx.stroke();
      break;
    }
    case 'chicken': {
      const bob=Math.sin(o.t*10)*o.h*0.04;
      ctx.translate(0,bob);
      ctx.fillStyle=COL.chicken;
      ctx.beginPath(); ctx.ellipse(o.w*0.5,-o.h*0.42,o.w*0.42,o.h*0.4,0,0,7); ctx.fill(); ctx.stroke(); // body
      ctx.beginPath(); ctx.arc(o.w*0.78,-o.h*0.7,o.h*0.22,0,7); ctx.fill(); ctx.stroke();              // head
      ctx.fillStyle=COL.coral; ctx.beginPath(); ctx.arc(o.w*0.78,-o.h*0.92,o.h*0.1,0,7); ctx.fill();   // comb
      ctx.beginPath(); ctx.moveTo(o.w*0.92,-o.h*0.68); ctx.lineTo(o.w*1.05,-o.h*0.62); ctx.lineTo(o.w*0.92,-o.h*0.56); ctx.closePath(); ctx.fill(); // beak
      ctx.fillStyle=COL.ink; ctx.beginPath(); ctx.arc(o.w*0.82,-o.h*0.74,o.h*0.04,0,7); ctx.fill();    // eye
      ctx.strokeStyle=COL.dirtD; ctx.beginPath(); ctx.moveTo(o.w*0.45,-o.h*0.04); ctx.lineTo(o.w*0.45,o.h*0.02); ctx.moveTo(o.w*0.6,-o.h*0.04); ctx.lineTo(o.w*0.6,o.h*0.02); ctx.stroke();
      break;
    }
    case 'mud': {
      ctx.fillStyle=COL.mud; ctx.beginPath(); ctx.ellipse(o.w*0.5,-o.h*0.3,o.w*0.5,o.h*0.9,0,0,7); ctx.fill(); ctx.stroke();
      ctx.fillStyle=COL.mudD; ctx.globalAlpha=0.7;
      ctx.beginPath(); ctx.ellipse(o.w*0.35,-o.h*0.4,o.w*0.12,o.h*0.4,0,0,7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(o.w*0.66,-o.h*0.5,o.w*0.1,o.h*0.34,0,0,7); ctx.fill(); ctx.globalAlpha=1;
      break;
    }
  }
  ctx.restore();
}

function render(){
  ctx.clearRect(0,0,VW,VH);
  drawSky();
  drawClouds();
  drawHills();
  drawKampung();
  drawGround();
  for(const o of obstacles) drawObstacle(o);
  drawButod();
  // live HUD numbers (only while playing; elements guaranteed defined by then)
  if(state===GS.PLAY && scoreEl){
    scoreEl.textContent = score;
    bestEl.textContent  = Math.max(best,score);
    rankEl.textContent = '#'+rankFor(currentPlayerName, score);
  }
}

/* ============================================================================
   MAIN LOOP  (fixed timestep, pause on blur)
   ========================================================================== */
let acc=0, last=performance.now();
let paused=false;
window.addEventListener('blur', ()=>{ if(state===GS.PLAY) pauseGame(); });
function frame(now){
  requestAnimationFrame(frame);
  let delta = now-last; last=now;
  if(delta>250) delta=250;                 // clamp tab-stall
  if(state===GS.PLAY){ acc+=delta; while(acc>=STEP){ update(STEP); acc-=STEP; } }
  render();
}
requestAnimationFrame(frame);

/* ============================================================================
   UI WIRING + LEADERBOARD (localStorage)
   ========================================================================== */
const $ = id => document.getElementById(id);
const hud=$('hud'), scoreEl=$('score'), bestEl=$('best'), rankEl=$('hud-rank');
const startScr=$('start'), pauseScr=$('pause'), overScr=$('over'), lbScr=$('leaderboard');

const LS_BEST='kajar_butod_best', LS_LB='kajar_butod_lb', LS_NAME='kajar_butod_name';
function loadBest(){ try{ return parseInt(localStorage.getItem(LS_BEST))||0; }catch(e){ return 0; } }
function saveBest(v){ try{ localStorage.setItem(LS_BEST, String(v)); }catch(e){} }
function cleanName(value){ return String(value||'').trim().replace(/\s+/g,' ').slice(0,14); }
function loadName(){ try{ return cleanName(localStorage.getItem(LS_NAME)); }catch(e){ return ''; } }
function saveName(value){ try{ localStorage.setItem(LS_NAME, value); }catch(e){} }
function loadLB(){
  try{
    const saved=JSON.parse(localStorage.getItem(LS_LB));
    if(!Array.isArray(saved)) return [];
    const players=new Map();
    saved.forEach(row=>{
      const name=cleanName(row&&row.name), score=Math.max(0,Number(row&&row.score)||0);
      const dist=Math.max(0,Number(row&&row.dist)||0), key=name.toLocaleLowerCase();
      if(!name) return;
      const previous=players.get(key);
      if(!previous || score>previous.score) players.set(key,{name,score,dist});
    });
    return [...players.values()].sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name)).slice(0,50);
  }catch(e){ return []; }
}
function saveLB(a){ try{ localStorage.setItem(LS_LB, JSON.stringify(a)); }catch(e){} }
best = loadBest();
let leaderboardRows = loadLB();
let currentPlayerName = loadName();

function rankFor(name, liveScore){
  const key=cleanName(name).toLocaleLowerCase();
  const saved=leaderboardRows.find(row=>row.name.toLocaleLowerCase()===key);
  const effectiveScore=Math.max(Number(liveScore)||0, saved?saved.score:0);
  return 1+leaderboardRows.filter(row=>row.name.toLocaleLowerCase()!==key && row.score>effectiveScore).length;
}

function recordScore(name, finalScore, finalDist){
  const safeName=cleanName(name); if(!safeName) return;
  const key=safeName.toLocaleLowerCase();
  const previous=leaderboardRows.find(row=>row.name.toLocaleLowerCase()===key);
  if(previous){
    previous.name=safeName;
    if(finalScore>previous.score){ previous.score=finalScore; previous.dist=finalDist; }
  }else leaderboardRows.push({name:safeName,score:finalScore,dist:finalDist});
  leaderboardRows.sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name));
  leaderboardRows=leaderboardRows.slice(0,50);
  saveLB(leaderboardRows);
}

function show(el){ el.classList.remove('hidden'); }
function hide(el){ el.classList.add('hidden'); }

function startGame(){
  const nameInput=$('player-name-input');
  const enteredName=cleanName(nameInput.value);
  if(!enteredName){
    $('player-name-error').classList.remove('hidden');
    nameInput.focus();
    return;
  }
  currentPlayerName=enteredName; saveName(currentPlayerName);
  $('player-name-error').classList.add('hidden');
  $('hud-player-name').textContent=currentPlayerName;
  resetRun();
  state=GS.PLAY;
  hide(startScr); hide(overScr); hide(lbScr); hide(pauseScr);
  show(hud);
  Audio_.resume(); if(!Audio_.isMuted()) Audio_.startMusic();
}
function pauseGame(){ if(state!==GS.PLAY) return; state=GS.PAUSE; Audio_.stopMusic(); show(pauseScr); }
function resumeGame(){ if(state!==GS.PAUSE) return; state=GS.PLAY; last=performance.now(); hide(pauseScr); if(!Audio_.isMuted()) Audio_.startMusic(); }

function toMenu(){
  state=GS.MENU; Audio_.stopMusic();
  hide(overScr); hide(pauseScr); hide(lbScr); hide(hud);
  show(startScr);
}

function showGameOver(){
  hide(hud);
  $('o-score').textContent = score;
  $('o-best').textContent  = best;
  $('o-dist').textContent  = Math.floor(distM)+' '+STR.distUnit;
  $('o-rank').textContent  = '#'+rankFor(currentPlayerName, score);
  $('saved-player-name').textContent = currentPlayerName;
  show(overScr);
}

function renderLB(){
  leaderboardRows = loadLB();
  const lb = leaderboardRows.slice(0,10);
  const list=$('lb-list'); list.innerHTML='';
  if(lb.length===0){ $('lb-empty').classList.remove('hidden'); return; }
  $('lb-empty').classList.add('hidden');
  const medals=['🥇','🥈','🥉'];
  lb.forEach((r,i)=>{
    const rank=1+lb.filter(other=>other.score>r.score).length;
    const li=document.createElement('li');
    if(rank===1) li.classList.add('top1');
    if(r.name.toLocaleLowerCase()===currentPlayerName.toLocaleLowerCase()) li.classList.add('current-player');
    li.innerHTML = `<span class="rk">${medals[rank-1]||rank}</span>`+
      `<span class="nm">👤 ${escapeHTML(r.name)}</span>`+
      `<span class="sc">⭐ ${r.score}</span>`+
      `<span class="ds">📏 ${r.dist}m</span>`;
    list.appendChild(li);
  });
}
function escapeHTML(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* Buttons */
function clickFX(){ Audio_.sfx.click(); }
$('start-btn').addEventListener('click', e=>{ e.stopPropagation(); clickFX(); startGame(); });
$('lb-btn').addEventListener('click', e=>{ e.stopPropagation(); clickFX(); renderLB(); hide(startScr); show(lbScr); });
$('lb-back-btn').addEventListener('click', e=>{ clickFX(); hide(lbScr); state===GS.OVER?show(overScr):show(startScr); });
$('resume-btn').addEventListener('click', e=>{ clickFX(); resumeGame(); });
$('pause-menu-btn').addEventListener('click', e=>{ clickFX(); toMenu(); });
$('pause-btn').addEventListener('click', e=>{ e.stopPropagation(); clickFX(); pauseGame(); });
$('again-btn').addEventListener('click', e=>{ e.stopPropagation(); clickFX(); startGame(); });
$('menu-btn').addEventListener('click', e=>{ e.stopPropagation(); clickFX(); toMenu(); });
$('player-name-input').value=currentPlayerName;
$('player-name-input').addEventListener('input', ()=>$('player-name-error').classList.add('hidden'));
$('player-name-input').addEventListener('keydown', e=>{ if(e.code==='Enter'){ e.preventDefault(); startGame(); } });

/* Mute */
const muteBtn=$('mute-btn');
muteBtn.addEventListener('click', e=>{
  const m=Audio_.toggleMute(); muteBtn.textContent = m?'��':'🔊';
  if(!m && state===GS.PLAY) Audio_.startMusic();
});

/* init HUD best */
bestEl.textContent = best;

















