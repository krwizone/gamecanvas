// main.js - extracted game logic with improvements
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

function resize(){
  canvas.width = innerWidth;
  canvas.height = innerHeight;
}
window.addEventListener('resize', resize);
resize();

// PLAYER
const player = {
  x: canvas.width/2,
  y: canvas.height/2,
  radius: 26,
  speed: 220,
  vx: 1,
  vy: 0,
  hp: 100,
  maxHp: 100,

  _attackRange: 60,
  get attackRange() { return Math.max(20, Math.min(100, this._attackRange)); },
  set attackRange(v){ this._attackRange = v; },

  attackDamage: 40,
  attackCooldown: 0
};

// INPUT
const keys = {w:false,a:false,s:false,d:false};
window.addEventListener('keydown',e=>{ if(e.key in keys) keys[e.key]=true; });
window.addEventListener('keyup',e=>{ if(e.key in keys) keys[e.key]=false; });
window.addEventListener('mousedown',e=>{ if(e.button===0) attack(); });

// JOYSTICK
const joystick = document.getElementById('joystickContainer');
const knob = document.getElementById('joyKnob');
const attackBtn = document.getElementById('attackBtn');
let joy = {x:0,y:0};
let active=false;
const isTouch = 'ontouchstart' in window;
if(isTouch){
  joystick.style.display='block';
  attackBtn.style.display='block';
  joystick.addEventListener('touchstart',e=>{ active=true; moveJoy(e.touches[0]); },{passive:false});
  joystick.addEventListener('touchmove',e=>{ if(active) moveJoy(e.touches[0]); },{passive:false});
  joystick.addEventListener('touchend',()=>{ active=false; joy.x=joy.y=0; knob.style.transform='translate(-50%,-50%)'; });
  attackBtn.addEventListener('touchstart',e=>{ e.preventDefault(); attack(); });
}
function moveJoy(t){
  const r = joystick.getBoundingClientRect();
  const dx = t.clientX - (r.left+r.width/2);
  const dy = t.clientY - (r.top+r.height/2);
  const dist = Math.min(50, Math.hypot(dx,dy));
  const a = Math.atan2(dy,dx);
  joy.x = Math.cos(a)*(dist/50);
  joy.y = Math.sin(a)*(dist/50);
  knob.style.transform = `translate(${joy.x*40}px,${joy.y*40}px)`;
}

// ENEMIES
const enemies = [];
const MAX_ENEMIES = 24;
const SPAWN_INTERVAL = 3000; // ms
const SPAWN_SAFE_DISTANCE = 220; // don't spawn closer than this to player

function spawnEnemy(){
  if(enemies.length >= MAX_ENEMIES) return;

  // try to spawn at a random edge (safer than random inside)
  const side = Math.floor(Math.random()*4);
  let x, y;
  if(side===0){ // left
    x = -20; y = Math.random()*canvas.height;
  } else if(side===1){ // right
    x = canvas.width + 20; y = Math.random()*canvas.height;
  } else if(side===2){ // top
    x = Math.random()*canvas.width; y = -20;
  } else { // bottom
    x = Math.random()*canvas.width; y = canvas.height + 20;
  }

  // ensure safe distance -- if player too close, push further out
  const dx = x - player.x; const dy = y - player.y;
  const d = Math.hypot(dx,dy) || 1;
  if(d < SPAWN_SAFE_DISTANCE){
    const angle = Math.atan2(dy,dx);
    x = player.x + Math.cos(angle)*(SPAWN_SAFE_DISTANCE + 40);
    y = player.y + Math.sin(angle)*(SPAWN_SAFE_DISTANCE + 40);
  }

  enemies.push({ x, y, r: 20, speed: 80 + Math.random()*40, dmg: 15, hp: 60 });
}
setInterval(spawnEnemy, SPAWN_INTERVAL);

// --- Multiplayer runtime state ---
let socket = null;
const others = new Map(); // other players by id

// UI elements (from index.html)
const serverUrlInput = document.getElementById('serverUrl');
const connectBtn = document.getElementById('connectBtn');
const mpStatus = document.getElementById('mpStatus');

connectBtn.addEventListener('click', ()=>{
  const url = serverUrlInput.value.trim();
  if(!url) return mpStatus.textContent = 'enter server URL';
  connectToServer(url);
});

function connectToServer(url){
  try{
    socket = io(url, { transports: ['websocket','polling'] });
  }catch(e){ mpStatus.textContent = 'connect failed'; return; }

  socket.on('connect', ()=>{
    mpStatus.textContent = 'connected';
    socket.emit('join', { name: 'Player' });
  });

  socket.on('players', (list)=>{
    list.forEach(p=>{ if(p.id !== socket.id) others.set(p.id, p); });
  });

  socket.on('playerJoined', (p)=>{ others.set(p.id,p); });
  socket.on('playerUpdated', (p)=>{ if(p.id !== socket.id) others.set(p.id,p); });
  socket.on('playerLeft', (id)=>{ others.delete(id); });

  socket.on('playerAttack', (data)=>{
    // simple visual: spawn a brief enemy-like marker at attacked position
    // we don't implement full hit detection here — server is authoritative in advanced setups
    // For now just log
    console.log('playerAttack', data);
  });

  socket.on('disconnect', ()=>{ mpStatus.textContent = 'disconnected'; others.clear(); });
}

// send updates periodically
setInterval(()=>{
  if(socket && socket.connected){
    socket.emit('update', { x: player.x, y: player.y, vx: player.vx, vy: player.vy, hp: player.hp });
  }
}, 100);


// ATTACK SYSTEM (angle-based)
function attack(){
  if(player.attackCooldown>0) return;
  player.attackCooldown = 0.4;

  const slashWidth = Math.PI/3; // 60 deg

  enemies.forEach(e=>{
    const dx = e.x - player.x;
    const dy = e.y - player.y;
    const dist = Math.hypot(dx,dy);
    if(dist > player.attackRange) return;

    const nx = dx / (dist || 1);
    const ny = dy / (dist || 1);

    const dirLen = Math.hypot(player.vx, player.vy) || 1;
    const pvx = player.vx/dirLen, pvy = player.vy/dirLen;

    const dot = nx*pvx + ny*pvy;
    const angleBetween = Math.acos(Math.max(-1, Math.min(1, dot)));
    if(angleBetween <= slashWidth/2) {
      e.hp -= player.attackDamage;
    }
  });

  for(let i=enemies.length-1;i>=0;i--){ if(enemies[i].hp<=0) enemies.splice(i,1); }
}

// GAME LOOP
let last = performance.now();
function loop(now){
  const dt = (now - last)/1000; last = now;

  let dx = 0, dy = 0;
  if(keys.w) dy--; if(keys.s) dy++;
  if(keys.a) dx--; if(keys.d) dx++;
  if(isTouch && (joy.x||joy.y)){ dx = joy.x; dy = joy.y; }

  const len = Math.hypot(dx,dy) || 1;
  player.vx = dx/len; player.vy = dy/len;

  player.x += player.vx * player.speed * dt;
  player.y += player.vy * player.speed * dt;

  // clamp to canvas so player cannot leave visible area
  player.x = Math.max(player.radius, Math.min(canvas.width - player.radius, player.x));
  player.y = Math.max(player.radius, Math.min(canvas.height - player.radius, player.y));

  player.attackCooldown = Math.max(0, player.attackCooldown - dt);

  updateEnemies(dt);
  render();

  if(player.hp <= 0){
    alert('GAME OVER');
    location.reload();
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ENEMY AI
function updateEnemies(dt){
  enemies.forEach(e=>{
    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const d = Math.hypot(dx,dy) || 1;
    e.x += (dx/d) * e.speed * dt;
    e.y += (dy/d) * e.speed * dt;

    if(d < player.radius + e.r){
      player.hp -= e.dmg * dt;
    }
  });
}

// RENDER
function render(){
  ctx.fillStyle = '#d2b48c';
  ctx.fillRect(0,0,canvas.width,canvas.height);

  drawKnight(player.x, player.y);
  drawHP(player.x, player.y);

  // draw other players (networked)
  others.forEach(p=>{
    ctx.fillStyle = '#2563eb';
    ctx.beginPath(); ctx.arc(p.x, p.y, 22, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font='12px sans-serif'; ctx.fillText(p.meta?.name||p.id.slice(0,4), p.x-16, p.y-28);
  });

  enemies.forEach(e=>{
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI*2); ctx.fill();
  });

  if(player.attackCooldown > 0.25){
    const angle = Math.atan2(player.vy, player.vx);
    const slashWidth = Math.PI/3;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 6; ctx.beginPath();
    ctx.arc(player.x, player.y, player.attackRange, angle - slashWidth/2, angle + slashWidth/2);
    ctx.stroke();
  }
}

// DRAW
function drawKnight(x,y){
  ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.arc(x,y,player.radius,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#6b7280'; ctx.fillRect(x-12,y-28,24,12);
  ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+player.vx*40,y+player.vy*40); ctx.stroke();
}

function drawHP(x,y){
  ctx.fillStyle = 'red'; ctx.fillRect(x-25,y-40,50,6);
  ctx.fillStyle = 'lime'; ctx.fillRect(x-25,y-40,50*(player.hp/player.maxHp),6);
}
