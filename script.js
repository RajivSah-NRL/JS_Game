const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayText = document.getElementById("overlayText");
const scoreValue = document.getElementById("scoreValue");
const comboValue = document.getElementById("comboValue");
const seasonValue = document.getElementById("seasonValue");
const energyFill = document.getElementById("energyFill");
const stabilityFill = document.getElementById("stabilityFill");
const seasonFill = document.getElementById("seasonFill");
const startButton = document.getElementById("startButton");
const restartButton = document.getElementById("restartButton");
const toast = document.getElementById("toast");
const coverArt = document.getElementById("coverArt");

const DESIGN_WIDTH = 1600;
const DESIGN_HEIGHT = 900;
const NODE_LAYOUT = [
  { x: 0.18, y: 0.24 },
  { x: 0.36, y: 0.17 },
  { x: 0.61, y: 0.16 },
  { x: 0.81, y: 0.28 },
  { x: 0.85, y: 0.55 },
  { x: 0.69, y: 0.77 },
  { x: 0.41, y: 0.82 },
  { x: 0.17, y: 0.72 },
  { x: 0.09, y: 0.49 },
];

const pointer = { x: 0, y: 0, active: false, down: false };
const keys = new Set();

let gameTime = 0;
let lastFrame = 0;
let toastTimer = 0;
let audioCtx = null;
let backgroundImage = null;

const state = {
  mode: "title",
  score: 0,
  combo: 1,
  comboTimer: 0,
  season: 1,
  seasonBloom: 0,
  stability: 100,
  shake: 0,
  particles: [],
  motes: [],
  nodes: [],
  blights: [],
  gardens: [],
  rippleBursts: [],
  weavingPath: [],
  weavingActive: false,
  spawnClock: 0,
  moteClock: 0,
  levelClock: 0,
  player: null,
};

function loadImages() {
  backgroundImage = new Image();
  backgroundImage.src = "assets/skyloom-reef-bg.png";

  backgroundImage.onerror = () => {
    backgroundImage = null;
  };

  coverArt.onerror = () => {
    coverArt.style.display = "none";
    coverArt.parentElement.style.background =
      "radial-gradient(circle at 20% 18%, rgba(255, 185, 109, 0.28), transparent 24%), linear-gradient(160deg, rgba(92, 224, 196, 0.18), rgba(6, 16, 28, 0.5))";
  };
}

function resizeCanvas() {
  const previousWidth = canvas.width || window.innerWidth;
  const previousHeight = canvas.height || window.innerHeight;

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const scaleX = canvas.width / previousWidth;
  const scaleY = canvas.height / previousHeight;

  if (state.player) {
    state.player.x *= scaleX;
    state.player.y *= scaleY;
    state.player.radius = scaleValue(18);
  }

  state.motes.forEach((mote) => {
    mote.x *= scaleX;
    mote.y *= scaleY;
  });

  state.blights.forEach((blight) => {
    blight.x *= scaleX;
    blight.y *= scaleY;
  });

  state.particles.forEach((particle) => {
    particle.x *= scaleX;
    particle.y *= scaleY;
  });

  state.gardens.forEach((garden) => {
    garden.points.forEach((point) => {
      point.x *= scaleX;
      point.y *= scaleY;
    });
  });

  if (pointer.active) {
    pointer.x *= scaleX;
    pointer.y *= scaleY;
  } else {
    pointer.x = canvas.width * 0.5;
    pointer.y = canvas.height * 0.5;
  }

  updateNodePositions(gameTime);
}

function scaleValue(value) {
  return value * Math.min(canvas.width / DESIGN_WIDTH, canvas.height / DESIGN_HEIGHT);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("toast--visible");
  toastTimer = 2.2;
}

function ensureAudio() {
  if (!audioCtx) {
    const AudioContextRef = window.AudioContext || window.webkitAudioContext;
    if (AudioContextRef) {
      audioCtx = new AudioContextRef();
    }
  }

  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

function playTone({ frequency, duration = 0.18, type = "sine", volume = 0.025, slideTo = null }) {
  if (!audioCtx) {
    return;
  }

  const now = audioCtx.currentTime;
  const oscillator = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);

  if (slideTo) {
    oscillator.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscillator.connect(gain);
  gain.connect(audioCtx.destination);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
}

function pointInPolygon(point, polygon) {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 0.00001) + xi;

    if (intersect) {
      inside = !inside;
    }
  }

  return inside;
}

function polygonArea(points) {
  let area = 0;

  for (let i = 0; i < points.length; i += 1) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }

  return Math.abs(area * 0.5);
}

function createPlayer() {
  return {
    x: canvas.width * 0.5,
    y: canvas.height * 0.56,
    vx: 0,
    vy: 0,
    angle: 0,
    radius: scaleValue(18),
    energy: 100,
    dashCooldown: 0,
    dashTimer: 0,
    pulse: 0,
    trail: [],
  };
}

function createNodes() {
  return NODE_LAYOUT.map((layout, index) => ({
    index,
    anchorX: layout.x,
    anchorY: layout.y,
    x: canvas.width * layout.x,
    y: canvas.height * layout.y,
    radius: scaleValue(28),
    phase: Math.random() * Math.PI * 2,
    swayX: 28 + Math.random() * 34,
    swayY: 20 + Math.random() * 30,
    corruption: 0.08 + Math.random() * 0.05,
    pulse: Math.random() * Math.PI * 2,
  }));
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function randomFromEdges() {
  const side = Math.floor(Math.random() * 4);

  if (side === 0) {
    return { x: randomRange(0, canvas.width), y: -40 };
  }
  if (side === 1) {
    return { x: canvas.width + 40, y: randomRange(0, canvas.height) };
  }
  if (side === 2) {
    return { x: randomRange(0, canvas.width), y: canvas.height + 40 };
  }

  return { x: -40, y: randomRange(0, canvas.height) };
}

function createMote() {
  const spawn = randomFromEdges();
  const hues = [172, 191, 42, 28, 302];
  const hue = hues[Math.floor(Math.random() * hues.length)];

  return {
    x: spawn.x,
    y: spawn.y,
    vx: randomRange(-45, 45),
    vy: randomRange(-45, 45),
    size: randomRange(4, 8),
    hue,
    life: randomRange(14, 22),
    sparkle: Math.random() * Math.PI * 2,
  };
}

function createBlight(strength = 1) {
  const spawn = randomFromEdges();
  const targetX = randomRange(canvas.width * 0.2, canvas.width * 0.8);
  const targetY = randomRange(canvas.height * 0.2, canvas.height * 0.8);
  const angle = Math.atan2(targetY - spawn.y, targetX - spawn.x);
  const speed = randomRange(36, 62) * (1 + state.season * 0.08) * strength;

  return {
    x: spawn.x,
    y: spawn.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: randomRange(18, 32) * strength,
    life: randomRange(20, 28),
    tendrilPhase: Math.random() * Math.PI * 2,
  };
}

function emitParticles(x, y, color, amount, config = {}) {
  for (let i = 0; i < amount; i += 1) {
    state.particles.push({
      x,
      y,
      vx: randomRange(-1, 1) * (config.spread || 120),
      vy: randomRange(-1, 1) * (config.spread || 120),
      radius: randomRange(config.minSize || 1.5, config.maxSize || 4.5),
      life: randomRange(config.minLife || 0.45, config.maxLife || 1.2),
      maxLife: 1,
      color,
    });
  }
}

function resetRun() {
  state.mode = "title";
  state.score = 0;
  state.combo = 1;
  state.comboTimer = 0;
  state.season = 1;
  state.seasonBloom = 0;
  state.stability = 100;
  state.shake = 0;
  state.particles = [];
  state.blights = [];
  state.gardens = [];
  state.rippleBursts = [];
  state.weavingPath = [];
  state.weavingActive = false;
  state.spawnClock = 0;
  state.moteClock = 0;
  state.levelClock = 0;
  state.player = createPlayer();
  state.nodes = createNodes();
  state.motes = Array.from({ length: 18 }, () => createMote());
  updateHud();
}

function startRun() {
  ensureAudio();
  if (state.mode === "running") {
    return;
  }

  if (state.mode === "gameover") {
    resetRun();
  }

  state.mode = "running";
  overlay.classList.remove("overlay--visible");
  playTone({ frequency: 220, duration: 0.35, type: "triangle", slideTo: 330, volume: 0.045 });
  showToast("Trace the nodes to close a bloom loop.");
}

function endRun() {
  if (state.mode === "gameover") {
    return;
  }

  state.mode = "gameover";
  overlay.classList.add("overlay--visible");
  overlayTitle.textContent = "The Reef Fell Quiet";
  overlayText.textContent =
    `You reached season ${state.season} and scored ${Math.round(state.score).toLocaleString()}. ` +
    "Restart the run to chart a new bloom path through the storm.";
  playTone({ frequency: 185, duration: 0.6, type: "sawtooth", slideTo: 92, volume: 0.05 });
}

function pauseToggle() {
  if (state.mode === "running") {
    state.mode = "paused";
    overlay.classList.add("overlay--visible");
    overlayTitle.textContent = "Skyloom Paused";
    overlayText.textContent = "The skiff is holding position. Resume whenever you're ready to weave again.";
  } else if (state.mode === "paused") {
    state.mode = "running";
    overlay.classList.remove("overlay--visible");
  }
}

function beginWeaving() {
  if (state.mode !== "running") {
    return;
  }

  if (!state.weavingActive) {
    state.weavingActive = true;
    state.weavingPath = [];
  }
}

function releaseWeaving() {
  state.weavingActive = false;
  if (state.weavingPath.length > 0) {
    showToast("Loop lost. Close back through the first node.");
    state.weavingPath = [];
  }
}

function triggerDash() {
  const player = state.player;
  if (!player || player.dashCooldown > 0 || state.mode !== "running") {
    return;
  }

  const angle = player.angle;
  player.vx += Math.cos(angle) * 340;
  player.vy += Math.sin(angle) * 340;
  player.dashCooldown = 2.4;
  player.dashTimer = 0.22;
  state.rippleBursts.push({ x: player.x, y: player.y, radius: 18, life: 0.55, color: "rgba(197, 255, 242, 0.9)" });

  state.motes.forEach((mote) => {
    const dx = mote.x - player.x;
    const dy = mote.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance < scaleValue(180)) {
      const push = 220 / Math.max(distance, 35);
      mote.vx += (dx / Math.max(distance, 1)) * push;
      mote.vy += (dy / Math.max(distance, 1)) * push;
    }
  });

  emitParticles(player.x, player.y, "rgba(189, 255, 239, 0.95)", 22, {
    spread: 180,
    minLife: 0.35,
    maxLife: 0.8,
  });
  playTone({ frequency: 390, duration: 0.16, type: "square", slideTo: 190, volume: 0.04 });
}

function updateNodePositions(time) {
  state.nodes.forEach((node) => {
    node.x =
      node.anchorX * canvas.width + Math.sin(time * 0.6 + node.phase) * scaleValue(node.swayX, DESIGN_HEIGHT);
    node.y =
      node.anchorY * canvas.height + Math.cos(time * 0.5 + node.phase) * scaleValue(node.swayY, DESIGN_HEIGHT);
    node.radius = scaleValue(26 + Math.sin(time * 1.8 + node.pulse) * 2);
  });
}

function registerNodeTouch() {
  if (!state.weavingActive || state.mode !== "running") {
    return;
  }

  const player = state.player;
  const touchRadius = scaleValue(36);

  for (const node of state.nodes) {
    const distance = Math.hypot(player.x - node.x, player.y - node.y);

    if (distance > node.radius + touchRadius) {
      continue;
    }

    if (node.corruption > 0.9) {
      showToast("That node is choked with blight. Purify it first.");
      return;
    }

    const firstNode = state.weavingPath[0];
    const lastNode = state.weavingPath[state.weavingPath.length - 1];

    if (lastNode === node.index) {
      return;
    }

    if (state.weavingPath.length >= 3 && node.index === firstNode) {
      closeLoop();
      return;
    }

    if (state.weavingPath.includes(node.index)) {
      return;
    }

    state.weavingPath.push(node.index);
    emitParticles(node.x, node.y, "rgba(199, 255, 231, 0.9)", 12, {
      spread: 90,
      minLife: 0.2,
      maxLife: 0.65,
    });
    playTone({ frequency: 320 + state.weavingPath.length * 40, duration: 0.08, type: "triangle", volume: 0.03 });
    return;
  }
}

function closeLoop() {
  const points = state.weavingPath.map((index) => {
    const node = state.nodes[index];
    return { x: node.x, y: node.y };
  });

  if (points.length < 3) {
    state.weavingPath = [];
    return;
  }

  const area = polygonArea(points);
  if (area < canvas.width * canvas.height * 0.006) {
    showToast("Loop too small. Cast a wider sanctuary.");
    state.weavingPath = [];
    playTone({ frequency: 180, duration: 0.12, type: "sawtooth", volume: 0.025 });
    return;
  }

  const captured = [];
  state.motes = state.motes.filter((mote) => {
    if (pointInPolygon(mote, points)) {
      captured.push(mote);
      return false;
    }
    return true;
  });

  const colorHue =
    captured.length > 0
      ? captured.reduce((sum, mote) => sum + mote.hue, 0) / captured.length
      : 172 + Math.random() * 28;

  const scoreGain = Math.round((area / 1200) * Math.max(1, captured.length) * state.combo * 1.2);
  state.score += scoreGain;
  state.seasonBloom = Math.min(100, state.seasonBloom + Math.min(28, captured.length * 9 + area / 22000));
  state.combo = Math.min(7.5, state.combo + 0.2 + captured.length * 0.14);
  state.comboTimer = 4.5;
  state.stability = Math.min(100, state.stability + captured.length * 1.8 + area / 18000);
  state.player.energy = Math.min(100, state.player.energy + 4 + captured.length * 1.4);

  state.gardens.push({
    points,
    hue: colorHue,
    life: 15 + captured.length * 1.15,
    maxLife: 18 + captured.length * 1.15,
    pulse: Math.random() * Math.PI * 2,
    strength: 1 + captured.length * 0.18,
  });

  captured.forEach((mote) => {
    emitParticles(mote.x, mote.y, `hsla(${mote.hue}, 90%, 72%, 0.92)`, 10, {
      spread: 150,
      minLife: 0.25,
      maxLife: 0.9,
      minSize: 1.8,
      maxSize: 5.6,
    });
  });

  state.rippleBursts.push({
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    radius: 22,
    life: 1,
    color: `hsla(${colorHue}, 88%, 78%, 0.75)`,
  });

  state.nodes.forEach((node) => {
    if (pointInPolygon(node, points)) {
      node.corruption = Math.max(0, node.corruption - 0.55);
    }
  });

  while (state.motes.length < 18 + state.season * 2) {
    state.motes.push(createMote());
  }

  state.weavingPath = [];
  playTone({
    frequency: 240 + Math.min(240, captured.length * 24),
    duration: 0.32,
    type: "triangle",
    slideTo: 480 + Math.min(180, captured.length * 14),
    volume: 0.05,
  });

  if (captured.length > 0) {
    showToast(`${captured.length} motes bloomed into sanctuary.`);
  } else {
    showToast("Sanctuary cast. Herd motes into the next loop.");
  }

  if (state.seasonBloom >= 100) {
    advanceSeason();
  }
}

function advanceSeason() {
  state.season += 1;
  state.seasonBloom = 0;
  state.stability = Math.min(100, state.stability + 18);
  state.player.energy = Math.min(100, state.player.energy + 14);
  state.nodes.forEach((node) => {
    node.corruption = Math.max(0, node.corruption - 0.28);
  });
  state.blights.push(createBlight(1.5));
  state.blights.push(createBlight(1.25));
  playTone({ frequency: 262, duration: 0.2, type: "triangle", slideTo: 523, volume: 0.05 });
  playTone({ frequency: 330, duration: 0.25, type: "triangle", slideTo: 660, volume: 0.04 });
  showToast(`Season ${state.season} opened. The reef shifts.`);
}

function updatePlayer(dt) {
  const player = state.player;

  const targetX = pointer.active ? pointer.x : player.x + Math.cos(player.angle) * 40;
  const targetY = pointer.active ? pointer.y : player.y + Math.sin(player.angle) * 40;
  const aimX = targetX - player.x;
  const aimY = targetY - player.y;
  const aimDistance = Math.hypot(aimX, aimY);

  if (aimDistance > 2) {
    player.vx += (aimX / aimDistance) * 210 * dt;
    player.vy += (aimY / aimDistance) * 210 * dt;
    player.angle = Math.atan2(aimY, aimX);
  }

  const keyX = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
  const keyY = (keys.has("KeyS") ? 1 : 0) - (keys.has("KeyW") ? 1 : 0);

  if (keyX !== 0 || keyY !== 0) {
    const keyAngle = Math.atan2(keyY, keyX);
    player.vx += Math.cos(keyAngle) * 270 * dt;
    player.vy += Math.sin(keyAngle) * 270 * dt;
    player.angle = keyAngle;
  }

  const gardenBoost = state.gardens.some((garden) => pointInPolygon(player, garden.points)) ? 1.06 : 1;

  player.vx *= Math.pow(0.84, dt * 60) * gardenBoost;
  player.vy *= Math.pow(0.84, dt * 60) * gardenBoost;

  const maxSpeed = player.dashTimer > 0 ? 520 : 270;
  const speed = Math.hypot(player.vx, player.vy);
  if (speed > maxSpeed) {
    player.vx = (player.vx / speed) * maxSpeed;
    player.vy = (player.vy / speed) * maxSpeed;
  }

  player.x = Math.min(canvas.width - player.radius, Math.max(player.radius, player.x + player.vx * dt));
  player.y = Math.min(canvas.height - player.radius, Math.max(player.radius, player.y + player.vy * dt));
  player.pulse += dt * 4;

  player.trail.push({ x: player.x, y: player.y, life: 0.5 });
  if (player.trail.length > 22) {
    player.trail.shift();
  }
  player.trail.forEach((trail) => {
    trail.life -= dt;
  });
  player.trail = player.trail.filter((trail) => trail.life > 0);

  player.energy -= (state.weavingActive ? 3.2 : 1.2) * dt;
  player.energy = Math.max(0, player.energy);
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.dashTimer = Math.max(0, player.dashTimer - dt);

  if (player.energy <= 0) {
    endRun();
  }

  registerNodeTouch();
}

function updateMotes(dt) {
  const player = state.player;

  state.motes.forEach((mote) => {
    const dx = player.x - mote.x;
    const dy = player.y - mote.y;
    const distance = Math.hypot(dx, dy);
    const attractionRadius = state.weavingActive ? scaleValue(230) : scaleValue(170);

    if (distance < attractionRadius) {
      const pull = (state.weavingActive ? 130 : 72) / Math.max(distance, 40);
      mote.vx += dx * pull * dt;
      mote.vy += dy * pull * dt;
    }

    state.blights.forEach((blight) => {
      const bdx = mote.x - blight.x;
      const bdy = mote.y - blight.y;
      const blightDistance = Math.hypot(bdx, bdy);
      if (blightDistance < blight.radius * 4.6) {
        const push = 150 / Math.max(blightDistance, 35);
        mote.vx += (bdx / Math.max(blightDistance, 1)) * push * dt;
        mote.vy += (bdy / Math.max(blightDistance, 1)) * push * dt;
      }
    });

    mote.sparkle += dt * 6;
    mote.x += mote.vx * dt;
    mote.y += mote.vy * dt;
    mote.vx *= Math.pow(0.96, dt * 60);
    mote.vy *= Math.pow(0.96, dt * 60);

    if (mote.x < -40 || mote.x > canvas.width + 40 || mote.y < -40 || mote.y > canvas.height + 40) {
      Object.assign(mote, createMote());
    }
  });
}

function updateBlights(dt) {
  const player = state.player;

  state.blights.forEach((blight) => {
    blight.life -= dt;
    blight.tendrilPhase += dt * 2;
    blight.x += blight.vx * dt;
    blight.y += blight.vy * dt;

    state.gardens.forEach((garden) => {
      if (pointInPolygon(blight, garden.points)) {
        blight.life -= dt * 3.5 * garden.strength;
        blight.vx *= 0.97;
        blight.vy *= 0.97;
      }
    });

    const playerDistance = Math.hypot(player.x - blight.x, player.y - blight.y);
    if (playerDistance < player.radius + blight.radius) {
      player.energy = Math.max(0, player.energy - 26 * dt);
      state.stability = Math.max(0, state.stability - 8 * dt);
      state.shake = Math.max(state.shake, 8);
      emitParticles(player.x, player.y, "rgba(255, 120, 124, 0.78)", 6, {
        spread: 90,
        minLife: 0.15,
        maxLife: 0.45,
      });
    }

    state.nodes.forEach((node) => {
      const distance = Math.hypot(node.x - blight.x, node.y - blight.y);
      if (distance < node.radius + blight.radius * 0.85) {
        node.corruption = Math.min(1, node.corruption + dt * 0.3);
      }
    });
  });

  state.blights = state.blights.filter(
    (blight) =>
      blight.life > 0 &&
      blight.x > -160 &&
      blight.x < canvas.width + 160 &&
      blight.y > -160 &&
      blight.y < canvas.height + 160,
  );
}

function updateGardens(dt) {
  state.gardens.forEach((garden) => {
    garden.life -= dt;
    garden.pulse += dt * 2.2;
    if (Math.random() < dt * 12) {
      const point = garden.points[Math.floor(Math.random() * garden.points.length)];
      emitParticles(point.x, point.y, `hsla(${garden.hue}, 90%, 70%, 0.7)`, 1, {
        spread: 50,
        minLife: 0.5,
        maxLife: 1.4,
        minSize: 2,
        maxSize: 5,
      });
    }
  });

  state.gardens = state.gardens.filter((garden) => garden.life > 0);
}

function updateRipples(dt) {
  state.rippleBursts.forEach((burst) => {
    burst.life -= dt;
    burst.radius += dt * 180;
  });
  state.rippleBursts = state.rippleBursts.filter((burst) => burst.life > 0);
}

function updateParticles(dt) {
  state.particles.forEach((particle) => {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= Math.pow(0.92, dt * 60);
    particle.vy *= Math.pow(0.92, dt * 60);
  });
  state.particles = state.particles.filter((particle) => particle.life > 0);
}

function updateSystems(dt) {
  state.levelClock += dt;
  state.spawnClock += dt;
  state.moteClock += dt;

  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = Math.max(1, state.combo - 0.8);
    }
  }

  if (state.spawnClock > Math.max(1.1, 3.4 - state.season * 0.15)) {
    state.spawnClock = 0;
    state.blights.push(createBlight(randomRange(0.95, 1.15)));
  }

  if (state.moteClock > 4.2 && state.motes.length < 18 + state.season * 2) {
    state.moteClock = 0;
    state.motes.push(createMote());
  }

  state.nodes.forEach((node) => {
    node.corruption = Math.min(1, node.corruption + dt * 0.009 * state.season);
  });

  const averageCorruption =
    state.nodes.reduce((sum, node) => sum + node.corruption, 0) / Math.max(1, state.nodes.length);
  state.stability = Math.max(0, Math.min(100, 100 - averageCorruption * 78 - state.blights.length * 1.3));
  state.shake = Math.max(0, state.shake - dt * 10);

  if (state.stability <= 5) {
    endRun();
  }
}

function updateHud() {
  scoreValue.textContent = Math.round(state.score).toLocaleString();
  comboValue.textContent = `x${state.combo.toFixed(1)}`;
  seasonValue.textContent = String(state.season);
  energyFill.style.width = `${state.player.energy}%`;
  stabilityFill.style.width = `${state.stability}%`;
  seasonFill.style.width = `${state.seasonBloom}%`;
}

function drawBackground(time) {
  ctx.save();

  if (backgroundImage && backgroundImage.complete && backgroundImage.naturalWidth > 0) {
    const imageRatio = backgroundImage.naturalWidth / backgroundImage.naturalHeight;
    const canvasRatio = canvas.width / canvas.height;
    let drawWidth = canvas.width;
    let drawHeight = canvas.height;

    if (imageRatio > canvasRatio) {
      drawHeight = canvas.height * 1.08;
      drawWidth = drawHeight * imageRatio;
    } else {
      drawWidth = canvas.width * 1.08;
      drawHeight = drawWidth / imageRatio;
    }

    const offsetX = Math.sin(time * 0.05) * 28;
    const offsetY = Math.cos(time * 0.04) * 18;
    ctx.globalAlpha = 0.52;
    ctx.drawImage(
      backgroundImage,
      (canvas.width - drawWidth) * 0.5 + offsetX,
      (canvas.height - drawHeight) * 0.5 + offsetY,
      drawWidth,
      drawHeight,
    );
  }

  const skyGradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  skyGradient.addColorStop(0, "rgba(5, 13, 20, 0.24)");
  skyGradient.addColorStop(0.4, "rgba(16, 38, 53, 0.08)");
  skyGradient.addColorStop(1, "rgba(4, 9, 16, 0.58)");
  ctx.fillStyle = skyGradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 6; i += 1) {
    const radius = canvas.width * (0.12 + i * 0.07);
    const x = canvas.width * (0.12 + i * 0.15) + Math.sin(time * 0.08 + i) * 40;
    const y = canvas.height * (0.18 + (i % 3) * 0.22) + Math.cos(time * 0.07 + i) * 20;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, i % 2 === 0 ? "rgba(92, 224, 196, 0.12)" : "rgba(255, 188, 109, 0.1)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 110; i += 1) {
    const x = (((i * 157) % 997) / 997) * canvas.width;
    const y = (((i * 263) % 701) / 701) * canvas.height;
    const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(time * 0.3 + i * 0.9));
    ctx.fillStyle = `rgba(255, 247, 230, ${0.04 + twinkle * 0.12})`;
    ctx.fillRect(x, y, 1.6, 1.6);
  }

  ctx.restore();
}

function drawGardens() {
  state.gardens.forEach((garden) => {
    const alpha = Math.max(0.14, (garden.life / garden.maxLife) * 0.36);
    ctx.beginPath();
    ctx.moveTo(garden.points[0].x, garden.points[0].y);
    for (let i = 1; i < garden.points.length; i += 1) {
      ctx.lineTo(garden.points[i].x, garden.points[i].y);
    }
    ctx.closePath();

    ctx.fillStyle = `hsla(${garden.hue}, 78%, 56%, ${alpha})`;
    ctx.fill();
    ctx.lineWidth = scaleValue(3);
    ctx.strokeStyle = `hsla(${garden.hue}, 88%, 76%, ${0.24 + alpha})`;
    ctx.shadowBlur = 18;
    ctx.shadowColor = `hsla(${garden.hue}, 90%, 70%, 0.35)`;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const centroidX = garden.points.reduce((sum, point) => sum + point.x, 0) / garden.points.length;
    const centroidY = garden.points.reduce((sum, point) => sum + point.y, 0) / garden.points.length;
    ctx.strokeStyle = `hsla(${garden.hue}, 100%, 82%, ${0.15 + Math.sin(garden.pulse) * 0.08})`;
    ctx.lineWidth = scaleValue(1.2);
    ctx.beginPath();
    ctx.arc(centroidX, centroidY, scaleValue(26 + Math.sin(garden.pulse) * 8), 0, Math.PI * 2);
    ctx.stroke();
  });
}

function drawBlights() {
  state.blights.forEach((blight) => {
    const glow = ctx.createRadialGradient(blight.x, blight.y, 0, blight.x, blight.y, blight.radius * 3.2);
    glow.addColorStop(0, "rgba(243, 92, 111, 0.45)");
    glow.addColorStop(0.45, "rgba(243, 92, 111, 0.18)");
    glow.addColorStop(1, "rgba(243, 92, 111, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(blight.x, blight.y, blight.radius * 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 130, 140, 0.32)";
    ctx.lineWidth = scaleValue(2);
    for (let i = 0; i < 4; i += 1) {
      const angle = blight.tendrilPhase + i * (Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(blight.x, blight.y);
      ctx.bezierCurveTo(
        blight.x + Math.cos(angle) * blight.radius * 1.6,
        blight.y + Math.sin(angle) * blight.radius * 0.9,
        blight.x + Math.cos(angle + 0.5) * blight.radius * 2.6,
        blight.y + Math.sin(angle - 0.3) * blight.radius * 2.1,
        blight.x + Math.cos(angle) * blight.radius * 3.2,
        blight.y + Math.sin(angle) * blight.radius * 3.1,
      );
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.fillStyle = "rgba(88, 10, 22, 0.9)";
    ctx.arc(blight.x, blight.y, blight.radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawNodes(time) {
  state.nodes.forEach((node) => {
    const corruptionTint = node.corruption * 220;
    const glowRadius = node.radius * (2.2 + Math.sin(time * 1.6 + node.phase) * 0.15);
    const glow = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, glowRadius);
    glow.addColorStop(
      0,
      `rgba(${140 + corruptionTint}, ${240 - corruptionTint * 0.8}, ${230 - corruptionTint}, 0.36)`,
    );
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(node.x, node.y, glowRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(time * 0.35 + node.phase);
    ctx.beginPath();
    ctx.moveTo(0, -node.radius * 1.2);
    ctx.lineTo(node.radius * 0.95, 0);
    ctx.lineTo(0, node.radius * 1.2);
    ctx.lineTo(-node.radius * 0.95, 0);
    ctx.closePath();
    ctx.fillStyle = `rgba(${255 - corruptionTint * 0.5}, ${238 - corruptionTint * 0.8}, ${185 - corruptionTint * 0.8}, 0.96)`;
    ctx.shadowBlur = 18;
    ctx.shadowColor = `rgba(255, 214, 160, ${0.2 + (1 - node.corruption) * 0.22})`;
    ctx.fill();
    ctx.restore();

    if (node.corruption > 0.45) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius * 1.48, 0, Math.PI * 2);
      ctx.lineWidth = scaleValue(2.2);
      ctx.strokeStyle = `rgba(243, 92, 111, ${0.16 + node.corruption * 0.3})`;
      ctx.stroke();
    }
  });
}

function drawCurrentPath() {
  if (state.weavingPath.length === 0) {
    return;
  }

  ctx.beginPath();
  const startNode = state.nodes[state.weavingPath[0]];
  ctx.moveTo(startNode.x, startNode.y);

  for (let i = 1; i < state.weavingPath.length; i += 1) {
    const node = state.nodes[state.weavingPath[i]];
    ctx.lineTo(node.x, node.y);
  }

  ctx.lineTo(state.player.x, state.player.y);
  ctx.strokeStyle = "rgba(224, 255, 247, 0.9)";
  ctx.lineWidth = scaleValue(4);
  ctx.shadowBlur = 18;
  ctx.shadowColor = "rgba(203, 255, 236, 0.45)";
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawMotes() {
  state.motes.forEach((mote) => {
    const pulse = Math.sin(mote.sparkle) * 0.5 + 0.5;
    const glow = ctx.createRadialGradient(mote.x, mote.y, 0, mote.x, mote.y, mote.size * 4.6);
    glow.addColorStop(0, `hsla(${mote.hue}, 95%, 72%, ${0.88 - pulse * 0.12})`);
    glow.addColorStop(1, `hsla(${mote.hue}, 95%, 60%, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(mote.x, mote.y, mote.size * 4.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = `hsla(${mote.hue}, 98%, ${72 + pulse * 6}%, 0.95)`;
    ctx.arc(mote.x, mote.y, mote.size, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawRipples() {
  state.rippleBursts.forEach((burst) => {
    ctx.beginPath();
    ctx.arc(burst.x, burst.y, burst.radius, 0, Math.PI * 2);
    ctx.strokeStyle = burst.color.replace(/0\.\d+\)/, `${Math.max(0.06, burst.life * 0.75)})`);
    ctx.lineWidth = scaleValue(3);
    ctx.stroke();
  });
}

function drawParticles() {
  state.particles.forEach((particle) => {
    ctx.beginPath();
    ctx.fillStyle = particle.color.replace(/0\.\d+\)/, `${Math.max(0.12, particle.life)})`);
    ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawPlayer() {
  const player = state.player;

  player.trail.forEach((trail, index) => {
    const alpha = (trail.life / 0.5) * (index / Math.max(1, player.trail.length));
    ctx.beginPath();
    ctx.fillStyle = `rgba(196, 255, 237, ${alpha * 0.26})`;
    ctx.arc(trail.x, trail.y, scaleValue(9) * alpha + 3, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);

  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, scaleValue(70));
  glow.addColorStop(0, "rgba(174, 255, 233, 0.36)");
  glow.addColorStop(1, "rgba(174, 255, 233, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, scaleValue(70), 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(scaleValue(22), 0);
  ctx.quadraticCurveTo(scaleValue(3), scaleValue(20), scaleValue(-22), scaleValue(15));
  ctx.lineTo(scaleValue(-8), 0);
  ctx.lineTo(scaleValue(-22), scaleValue(-15));
  ctx.quadraticCurveTo(scaleValue(3), scaleValue(-20), scaleValue(22), 0);
  ctx.closePath();
  ctx.fillStyle = "rgba(228, 255, 240, 0.96)";
  ctx.shadowBlur = 22;
  ctx.shadowColor = "rgba(178, 255, 235, 0.45)";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(scaleValue(-8), 0);
  ctx.lineTo(scaleValue(-28), scaleValue(18));
  ctx.lineTo(scaleValue(-14), scaleValue(2));
  ctx.closePath();
  ctx.fillStyle = "rgba(121, 238, 212, 0.92)";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(scaleValue(-8), 0);
  ctx.lineTo(scaleValue(-28), scaleValue(-18));
  ctx.lineTo(scaleValue(-14), scaleValue(-2));
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(scaleValue(12), 0, scaleValue(5), 0, Math.PI * 2);
  ctx.fillStyle = `rgba(255, 214, 138, ${0.75 + Math.sin(player.pulse * 2.2) * 0.16})`;
  ctx.fill();

  ctx.restore();
}

function drawVignette() {
  const gradient = ctx.createRadialGradient(
    canvas.width * 0.5,
    canvas.height * 0.45,
    canvas.width * 0.14,
    canvas.width * 0.5,
    canvas.height * 0.5,
    canvas.width * 0.7,
  );
  gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0.26)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function render(time) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const shakeX = state.shake > 0 ? randomRange(-state.shake, state.shake) : 0;
  const shakeY = state.shake > 0 ? randomRange(-state.shake, state.shake) : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);
  drawBackground(time);
  drawGardens();
  drawBlights();
  drawNodes(time);
  drawCurrentPath();
  drawMotes();
  drawRipples();
  drawParticles();
  drawPlayer();
  drawVignette();
  ctx.restore();
}

function tick(timestamp) {
  const dt = Math.min(0.033, (timestamp - lastFrame) / 1000 || 0.016);
  lastFrame = timestamp;
  gameTime += dt;

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) {
      toast.classList.remove("toast--visible");
    }
  }

  updateNodePositions(gameTime);

  if (state.mode === "running") {
    updatePlayer(dt);
    updateMotes(dt);
    updateBlights(dt);
    updateGardens(dt);
    updateRipples(dt);
    updateParticles(dt);
    updateSystems(dt);
    updateHud();
  }

  render(gameTime);
  requestAnimationFrame(tick);
}

canvas.addEventListener("mousemove", (event) => {
  const rect = canvas.getBoundingClientRect();
  pointer.x = event.clientX - rect.left;
  pointer.y = event.clientY - rect.top;
  pointer.active = true;
});

canvas.addEventListener("mouseleave", () => {
  pointer.active = false;
});

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 0) {
    pointer.down = true;
    beginWeaving();
  }
});

window.addEventListener("mouseup", (event) => {
  if (event.button === 0) {
    pointer.down = false;
    if (!keys.has("KeyE")) {
      releaseWeaving();
    }
  }
});

window.addEventListener("keydown", (event) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
  }

  keys.add(event.code);

  if (event.code === "KeyE") {
    beginWeaving();
  }

  if (event.code === "Space") {
    triggerDash();
  }

  if (event.code === "KeyP") {
    pauseToggle();
  }

  if (event.code === "KeyR") {
    resetRun();
    overlay.classList.add("overlay--visible");
    overlayTitle.textContent = "Weave The Reef Back To Life";
    overlayText.textContent =
      "Guide your skiff through a floating coral storm. Gather drifting echo motes, then trace a loop through ancient nodes to bloom a sanctuary around them.";
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
  if (event.code === "KeyE" && !pointer.down) {
    releaseWeaving();
  }
});

window.addEventListener("resize", resizeCanvas);
startButton.addEventListener("click", startRun);
restartButton.addEventListener("click", () => {
  resetRun();
  overlay.classList.add("overlay--visible");
  overlayTitle.textContent = "Weave The Reef Back To Life";
  overlayText.textContent =
    "Guide your skiff through a floating coral storm. Gather drifting echo motes, then trace a loop through ancient nodes to bloom a sanctuary around them.";
});

loadImages();
resetRun();
resizeCanvas();
requestAnimationFrame(tick);
