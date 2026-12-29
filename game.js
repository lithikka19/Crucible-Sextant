const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const HUD_HEIGHT = 64;
const MAX_LEVEL = 2;

const GameState = Object.freeze({
    START_SCREEN: 'START_SCREEN',
    PLAYING: 'PLAYING',
    LEVEL_COMPLETED: 'LEVEL_COMPLETED',
    GAME_OVER: 'GAME_OVER',
    VICTORY: 'VICTORY'
});

let currentState = GameState.START_SCREEN;
let score = 0;
let level = 1;

const keys = {};
const mouse = { x: LOGICAL_WIDTH / 2, y: LOGICAL_HEIGHT / 2, down: false };
let sextantAngle = Math.PI * 0.5;
let mirrorAngle = 0;
let targetMirrorAngle = 0;
let isMirrorAligned = false;
let laneProgress = 0;
let alignmentTolerance = 0.12;

let shoals = [];
let slagCrusts = [];
let sextantNodes = [];
let waterLevelY = LOGICAL_HEIGHT;
let waterTimer = 0;
let activeNodeIndex = 0;
let levelTimer = 60;
let elapsedTime = 0;
let shakeFrames = 0;
let lastMirrorSoundTime = 0;

const AudioEngine = {
    ctx: null,
    ambienceStarted: false,
    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    },
    startFoundryAmbience() {
        this.init();
        if (!this.ctx || this.ambienceStarted) return;
        this.ambienceStarted = true;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = 52;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 140;

        gain.gain.value = 0.04;
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
    },
    playMirrorTick() {
        const now = performance.now();
        if (now - lastMirrorSoundTime < 75) return;
        lastMirrorSoundTime = now;
        if (!this.ctx) return;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(340, this.ctx.currentTime + 0.05);
        gain.gain.setValueAtTime(0.06, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.055);
    },
    playCollision() {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(140, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(45, this.ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.14, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.18);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.19);
    },
    playLevelComplete() {
        if (!this.ctx) return;
        const notes = [440, 554.37, 659.25, 880];
        notes.forEach((freq, idx) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            const start = this.ctx.currentTime + idx * 0.09;
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, start);
            gain.gain.setValueAtTime(0.1, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(start);
            osc.stop(start + 0.26);
        });
    }
};

const controlLevers = [
    { x: 180, y: 580, label: 'LOWER LEVER A', submerged: false },
    { x: 1040, y: 452, label: 'LOWER LEVER B', submerged: false }
];

function configureLevel(lvl) {
    laneProgress = 0;
    waterLevelY = LOGICAL_HEIGHT;
    waterTimer = 0;
    activeNodeIndex = 0;
    elapsedTime = 0;
    levelTimer = lvl === 1 ? 60 : lvl === 2 ? 50 : 45;
    for (const l of controlLevers) l.submerged = false;
    if (lvl === 1) {
        // Guided stage: 1 sextant node, fewer/slower shoals, basic static obstacles
        alignmentTolerance = 0.2;
        sextantNodes = [{ x: LOGICAL_WIDTH / 2, y: 280, radius: 125 }];
        shoals = [
            { x: 220, y: 615, w: 110, h: 24, speed: 0.45, dir: 1 },
            { x: 950, y: 615, w: 110, h: 24, speed: 0.45, dir: -1 }
        ];
        slagCrusts = [
            { x: 370, y: 448, w: 44, h: 20, vx: 0, minX: 370, maxX: 370 },
            { x: 880, y: 448, w: 44, h: 20, vx: 0, minX: 880, maxX: 880 }
        ];
    } else if (lvl === 2) {
        // Multi-node challenge: 2 sextant nodes, more & faster shoals, active sliding slag crusts
        alignmentTolerance = 0.14;
        sextantNodes = [
            { x: LOGICAL_WIDTH * 0.32, y: 255, radius: 95 },
            { x: LOGICAL_WIDTH * 0.68, y: 255, radius: 95 }
        ];
        shoals = [
            { x: 160, y: 615, w: 120, h: 26, speed: 1.4, dir: 1 },
            { x: 940, y: 615, w: 120, h: 26, speed: 1.9, dir: -1 },
            { x: 360, y: 648, w: 110, h: 22, speed: 2.2, dir: -1 },
            { x: 760, y: 648, w: 115, h: 22, speed: 1.7, dir: 1 }
        ];
        slagCrusts = [
            { x: 200, y: 448, w: 48, h: 22, vx: 1.2, minX: 150, maxX: 380 },
            { x: 900, y: 448, w: 52, h: 22, vx: -1.4, minX: 850, maxX: 1080 },
            { x: 260, y: 318, w: 44, h: 22, vx: 1.0, minX: 250, maxX: 410 },
            { x: 580, y: 610, w: 56, h: 22, vx: 1.5, minX: 460, maxX: 760 }
        ];
    } else {
        alignmentTolerance = 0.1;
        sextantNodes = [
            { x: LOGICAL_WIDTH * 0.32, y: 255, radius: 95 },
            { x: LOGICAL_WIDTH * 0.68, y: 255, radius: 95 }
        ];
        shoals = [
            { x: 180, y: 615, w: 130, h: 26, speed: 1.6, dir: 1 },
            { x: 920, y: 615, w: 120, h: 26, speed: 2.1, dir: -1 },
            { x: 340, y: 648, w: 105, h: 22, speed: 2.5, dir: -1 },
            { x: 740, y: 648, w: 140, h: 22, speed: 1.9, dir: 1 }
        ];
        slagCrusts = [
            { x: 200, y: 448, w: 48, h: 22, vx: 1.6, minX: 150, maxX: 380 },
            { x: 900, y: 448, w: 52, h: 22, vx: -1.8, minX: 850, maxX: 1080 },
            { x: 260, y: 318, w: 44, h: 22, vx: 1.4, minX: 250, maxX: 410 },
            { x: 580, y: 610, w: 60, h: 22, vx: 2.0, minX: 440, maxX: 780 }
        ];
    }
}

configureLevel(1);

const player = {
    x: 220,
    y: 430,
    w: 32,
    h: 44,
    vx: 0,
    vy: 0,
    speed: 4.5,
    jumpForce: -11,
    onGround: false,
    facing: 1,
    walkTime: 0,
    aimAngle: 0,
    health: 3,
    invulnTimer: 0
};

const playerTrails = [];

const embers = Array.from({ length: 28 }, () => ({
    x: Math.random() * LOGICAL_WIDTH,
    y: LOGICAL_HEIGHT - 40 - Math.random() * 260,
    r: 1.5 + Math.random() * 2.5,
    speedY: 0.4 + Math.random() * 0.9,
    drift: (Math.random() - 0.5) * 0.4,
    alpha: 0.4 + Math.random() * 0.6
}));

function resizeCanvas() {
    const container = document.getElementById('game-container');
    const style = getComputedStyle(container);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);

    const availWidth = container.clientWidth - padX;
    const availHeight = container.clientHeight - padY;
    const targetAspect = LOGICAL_WIDTH / LOGICAL_HEIGHT;

    let displayWidth = availWidth;
    let displayHeight = displayWidth / targetAspect;

    if (displayHeight > availHeight) {
        displayHeight = availHeight;
        displayWidth = displayHeight * targetAspect;
    }

    canvas.style.width = `${Math.floor(displayWidth)}px`;
    canvas.style.height = `${Math.floor(displayHeight)}px`;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawMetalWalls() {
    // Base dark metal gradient
    const wallGrad = ctx.createLinearGradient(0, HUD_HEIGHT, 0, LOGICAL_HEIGHT);
    wallGrad.addColorStop(0, '#12151c');
    wallGrad.addColorStop(0.65, '#1a1e28');
    wallGrad.addColorStop(1, '#2b1612');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, HUD_HEIGHT, LOGICAL_WIDTH, LOGICAL_HEIGHT - HUD_HEIGHT);

    // Vertical steel panel seams and rivets
    const panelWidth = 160;
    ctx.strokeStyle = '#0d1016';
    ctx.lineWidth = 2;
    for (let x = panelWidth; x < LOGICAL_WIDTH; x += panelWidth) {
        ctx.beginPath();
        ctx.moveTo(x, HUD_HEIGHT);
        ctx.lineTo(x, LOGICAL_HEIGHT - 90);
        ctx.stroke();

        ctx.fillStyle = '#2d3444';
        for (let y = HUD_HEIGHT + 30; y < LOGICAL_HEIGHT - 100; y += 80) {
            ctx.beginPath();
            ctx.arc(x - 10, y, 2.5, 0, Math.PI * 2);
            ctx.arc(x + 10, y, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawPipes() {
    // Overhead horizontal main pipe
    ctx.fillStyle = '#262c3a';
    ctx.fillRect(0, HUD_HEIGHT + 24, LOGICAL_WIDTH, 22);
    ctx.fillStyle = '#363f52';
    ctx.fillRect(0, HUD_HEIGHT + 27, LOGICAL_WIDTH, 5);

    // Pipe flanges
    ctx.fillStyle = '#1b202b';
    for (let x = 120; x < LOGICAL_WIDTH; x += 240) {
        ctx.fillRect(x - 5, HUD_HEIGHT + 20, 10, 30);
    }

    // Vertical side pipes
    const verticalPipes = [95, 1165];
    for (const px of verticalPipes) {
        ctx.fillStyle = '#232836';
        ctx.fillRect(px, HUD_HEIGHT + 46, 26, LOGICAL_HEIGHT - HUD_HEIGHT - 130);
        ctx.fillStyle = '#323a4d';
        ctx.fillRect(px + 4, HUD_HEIGHT + 46, 6, LOGICAL_HEIGHT - HUD_HEIGHT - 130);

        // Pipe joints
        ctx.fillStyle = '#181c26';
        for (let y = HUD_HEIGHT + 120; y < LOGICAL_HEIGHT - 120; y += 130) {
            ctx.fillRect(px - 4, y, 34, 10);
        }
    }
}

function drawMachinery(time) {
    // Central smelting crucible / furnace
    const cx = LOGICAL_WIDTH / 2;
    const cy = 260;

    // Support chains
    ctx.strokeStyle = '#3c4559';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 85, HUD_HEIGHT + 46);
    ctx.lineTo(cx - 85, cy - 40);
    ctx.moveTo(cx + 85, HUD_HEIGHT + 46);
    ctx.lineTo(cx + 85, cy - 40);
    ctx.stroke();

    // Crucible body
    ctx.fillStyle = '#242936';
    ctx.beginPath();
    ctx.moveTo(cx - 105, cy - 40);
    ctx.lineTo(cx + 105, cy - 40);
    ctx.lineTo(cx + 75, cy + 95);
    ctx.lineTo(cx - 75, cy + 95);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3c4559';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Molten glow inside crucible top
    const glow = 0.75 + Math.sin(time * 0.004) * 0.15;
    const crucibleGlow = ctx.createRadialGradient(cx, cy - 40, 10, cx, cy - 40, 110);
    crucibleGlow.addColorStop(0, `rgba(255, 200, 70, ${glow})`);
    crucibleGlow.addColorStop(0.5, `rgba(255, 95, 20, ${glow * 0.6})`);
    crucibleGlow.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = crucibleGlow;
    ctx.fillRect(cx - 120, cy - 120, 240, 100);

    // Pouring molten stream
    const streamGrad = ctx.createLinearGradient(cx, cy + 95, cx, LOGICAL_HEIGHT - 60);
    streamGrad.addColorStop(0, '#ffd166');
    streamGrad.addColorStop(0.5, '#ff6b1a');
    streamGrad.addColorStop(1, '#e63900');
    ctx.fillStyle = streamGrad;
    ctx.fillRect(cx - 8, cy + 95, 16, LOGICAL_HEIGHT - (cy + 95) - 60);

    // Background gear silhouette (left)
    drawGear(260, 250, 56, 10, time * 0.0004);
    drawGear(345, 315, 36, 8, -time * 0.0006);
}

function drawGear(x, y, radius, teeth, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#1e232e';
    ctx.strokeStyle = '#2c3344';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(-6, -radius - 10, 12, 12);
        ctx.restore();
    }

    ctx.fillStyle = '#12151c';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawPlatforms() {
    const platforms = [
        { x: 140, y: 470, w: 300, h: 18 },
        { x: 840, y: 470, w: 300, h: 18 },
        { x: 240, y: 340, w: 220, h: 16 },
        { x: 820, y: 340, w: 220, h: 16 }
    ];

    for (const p of platforms) {
        // Support struts
        ctx.strokeStyle = '#252b38';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(p.x + 20, p.y + p.h);
        ctx.lineTo(p.x + 20, LOGICAL_HEIGHT - 60);
        ctx.moveTo(p.x + p.w - 20, p.y + p.h);
        ctx.lineTo(p.x + p.w - 20, LOGICAL_HEIGHT - 60);
        ctx.stroke();

        // Platform deck
        ctx.fillStyle = '#2c3342';
        ctx.fillRect(p.x, p.y, p.w, p.h);

        // Hazard stripe accent
        ctx.fillStyle = '#d97706';
        ctx.fillRect(p.x, p.y, p.w, 4);

        // Railing
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 18);
        ctx.lineTo(p.x + p.w, p.y - 18);
        for (let rx = p.x; rx <= p.x + p.w; rx += 40) {
            ctx.moveTo(rx, p.y);
            ctx.lineTo(rx, p.y - 18);
        }
        ctx.stroke();
    }
}

function drawMoltenLava(time) {
    const lavaTop = LOGICAL_HEIGHT - 68;

    // Ambient upward glow
    const ambient = ctx.createLinearGradient(0, lavaTop - 140, 0, LOGICAL_HEIGHT);
    ambient.addColorStop(0, 'rgba(255, 80, 10, 0)');
    ambient.addColorStop(0.7, 'rgba(255, 90, 15, 0.25)');
    ambient.addColorStop(1, 'rgba(255, 130, 20, 0.55)');
    ctx.fillStyle = ambient;
    ctx.fillRect(0, lavaTop - 140, LOGICAL_WIDTH, 140 + 68);

    // Lava surface
    const lavaGrad = ctx.createLinearGradient(0, lavaTop, 0, LOGICAL_HEIGHT);
    lavaGrad.addColorStop(0, '#ffae2b');
    lavaGrad.addColorStop(0.35, '#ff5500');
    lavaGrad.addColorStop(1, '#991b00');
    ctx.fillStyle = lavaGrad;
    ctx.beginPath();
    ctx.moveTo(0, LOGICAL_HEIGHT);
    for (let x = 0; x <= LOGICAL_WIDTH; x += 32) {
        const wave = Math.sin(x * 0.02 + time * 0.003) * 4;
        ctx.lineTo(x, lavaTop + wave);
    }
    ctx.lineTo(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Rising embers
    for (const e of embers) {
        e.y -= e.speedY;
        e.x += e.drift;
        if (e.y < HUD_HEIGHT + 20) {
            e.y = lavaTop;
            e.x = Math.random() * LOGICAL_WIDTH;
        }
        ctx.fillStyle = `rgba(255, 190, 80, ${e.alpha})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawHUD() {
    ctx.fillStyle = '#141821';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, HUD_HEIGHT);
    ctx.strokeStyle = '#2c3446';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, HUD_HEIGHT);
    ctx.lineTo(LOGICAL_WIDTH, HUD_HEIGHT);
    ctx.stroke();

    ctx.textBaseline = 'middle';

    // Left: Title & Health pips
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CRUCIBLE SEXTANT', 20, 22);

    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('HP:', 20, 46);
    for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < player.health ? '#ef4444' : '#334155';
        ctx.fillRect(48 + i * 22, 40, 16, 10);
    }

    // Center-Left: Level, Score & Timer
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(`LEVEL ${level}/${MAX_LEVEL}`, 150, 22);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`SCORE: ${score}`, 150, 45);

    ctx.fillStyle = levelTimer <= 10 ? '#f87171' : '#e2e8f0';
    ctx.fillText(`TIME: ${Math.ceil(levelTimer)}s`, 255, 22);

    // Center: Mirror Alignment
    const mirrorDeg = Math.round((mirrorAngle * 180) / Math.PI);
    const sign = mirrorDeg > 0 ? '+' : '';
    ctx.textAlign = 'center';
    ctx.fillStyle = isMirrorAligned ? '#4ade80' : '#38bdf8';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(
        isMirrorAligned ? `MIRROR: ALIGNED (${sign}${mirrorDeg}°)` : `MIRROR: ${sign}${mirrorDeg}°`,
        LOGICAL_WIDTH * 0.48,
        22
    );

    // Progress Bar
    const barW = 180;
    const barX = LOGICAL_WIDTH * 0.48 - barW / 2;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(barX, 38, barW, 12);
    ctx.fillStyle = isMirrorAligned ? '#4ade80' : '#f59e0b';
    ctx.fillRect(barX, 38, (barW * Math.min(100, laneProgress)) / 100, 12);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, 38, barW, 12);

    // Right: Progress % & Remaining Objectives
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(`PROGRESS: ${Math.floor(laneProgress)}%`, LOGICAL_WIDTH - 20, 22);

    const remainingObj = laneProgress >= 100 ? 0 : 1;
    ctx.fillStyle = remainingObj === 0 ? '#4ade80' : '#cbd5e1';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(
        `OBJECTIVES LEFT: ${remainingObj} (Chart Safe Lane)`,
        LOGICAL_WIDTH - 20,
        45
    );

    if (level === 1 && currentState === GameState.PLAYING) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.fillRect(LOGICAL_WIDTH / 2 - 230, HUD_HEIGHT + 8, 460, 26);
        ctx.fillStyle = '#fde68a';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('GUIDE: Press Q / E or Scroll to align the mirror with the target', LOGICAL_WIDTH / 2, HUD_HEIGHT + 21);
    }
}

function resetGame() {
    score = 0;
    level = 1;
    player.x = 220;
    player.y = 430;
    player.vx = 0;
    player.vy = 0;
    player.health = 3;
    player.invulnTimer = 0;
    mirrorAngle = 0;
    sextantAngle = Math.PI * 0.5;
    configureLevel(1);
}

function setGameState(nextState, reason = '') {
    currentState = nextState;

    const titleOverlay = document.getElementById('title-overlay');
    const stateOverlay = document.getElementById('state-overlay');
    const stateTitle = document.getElementById('state-title');
    const stateMessage = document.getElementById('state-message');
    const stateBtn = document.getElementById('state-action-btn');

    titleOverlay.classList.add('hidden');
    stateOverlay.classList.add('hidden');
    stateTitle.className = 'state-title';

    if (nextState === GameState.START_SCREEN) {
        resetGame();
        titleOverlay.classList.remove('hidden');
    } else if (nextState === GameState.LEVEL_COMPLETED) {
        AudioEngine.playLevelComplete();
        stateTitle.textContent = `LEVEL ${level} COMPLETED`;
        stateMessage.textContent = `Great work! Prepare for Level ${level + 1}.`;
        stateBtn.textContent = 'NEXT LEVEL';
        stateOverlay.classList.remove('hidden');
    } else if (nextState === GameState.GAME_OVER) {
        stateTitle.textContent = 'GAME OVER';
        stateTitle.classList.add('gameover');
        const detail = reason ? `${reason} ` : '';
        stateMessage.textContent = `${detail}Reached Level ${level} with a score of ${score}.`;
        stateBtn.textContent = 'TRY AGAIN';
        stateOverlay.classList.remove('hidden');
    } else if (nextState === GameState.VICTORY) {
        AudioEngine.playLevelComplete();
        stateTitle.textContent = 'VICTORY!';
        stateTitle.classList.add('victory');
        stateMessage.textContent = `You conquered the Crucible Sextant! Final Score: ${score}.`;
        stateBtn.textContent = 'PLAY AGAIN';
        stateOverlay.classList.remove('hidden');
    }
}

function updatePlayer(dt) {
    if (currentState !== GameState.PLAYING) return;

    const moveLeft = keys['ArrowLeft'] || keys['KeyA'];
    const moveRight = keys['ArrowRight'] || keys['KeyD'];
    const jump = keys['ArrowUp'] || keys['KeyW'] || keys['Space'];

    if (moveLeft) {
        player.vx = -player.speed;
        player.facing = -1;
    } else if (moveRight) {
        player.vx = player.speed;
        player.facing = 1;
    } else {
        player.vx *= 0.8;
    }

    if (jump && player.onGround) {
        player.vy = player.jumpForce;
        player.onGround = false;
    }

    player.vy += 0.55; // gravity
    player.x += player.vx;
    player.y += player.vy;

    // Keep within playfield bounds
    if (player.x < 24) player.x = 24;
    if (player.x + player.w > LOGICAL_WIDTH - 24) player.x = LOGICAL_WIDTH - 24 - player.w;

    // Platform collisions (matches drawPlatforms)
    const platforms = [
        { x: 140, y: 470, w: 300 },
        { x: 840, y: 470, w: 300 },
        { x: 240, y: 340, w: 220 },
        { x: 820, y: 340, w: 220 }
    ];

    player.onGround = false;
    for (const p of platforms) {
        const withinX = player.x + player.w > p.x && player.x < p.x + p.w;
        const feetY = player.y + player.h;
        if (withinX && player.vy >= 0 && feetY >= p.y && feetY <= p.y + 18) {
            player.y = p.y - player.h;
            player.vy = 0;
            player.onGround = true;
        }
    }

    // Floor safety net above lava
    const floorY = LOGICAL_HEIGHT - 88;
    if (player.y + player.h > floorY) {
        player.y = floorY - player.h;
        player.vy = 0;
        player.onGround = true;
    }

    if (player.invulnTimer > 0) player.invulnTimer -= 1;

    // Dangerous contact with cooling slag crusts and moving shoals
    const hazards = [...slagCrusts, ...shoals];
    for (const h of hazards) {
        const hit =
            player.x < h.x + h.w &&
            player.x + player.w > h.x &&
            player.y < h.y + h.h &&
            player.y + player.h > h.y;
        if (hit && player.invulnTimer <= 0) {
            player.health -= 1;
            player.invulnTimer = 60;
            player.vy = -7;
            shakeFrames = 14;
            AudioEngine.playCollision();
            if (player.health <= 0) {
                setGameState(GameState.GAME_OVER, 'Health reached zero.');
            }
            break;
        }
    }

    // Walk animation & movement trail
    if (Math.abs(player.vx) > 0.6 && player.onGround) {
        player.walkTime += dt * 0.015;
        if (Math.random() < 0.35) {
            playerTrails.push({
                x: player.x + player.w / 2,
                y: player.y + player.h - 4,
                r: 2 + Math.random() * 2,
                alpha: 0.7
            });
        }
    } else {
        player.walkTime = 0;
    }

    // Aim sextant toward mouse
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h * 0.45;
    player.aimAngle = Math.atan2(mouse.y - cy, mouse.x - cx);
}

function drawSlagCrusts() {
    for (const c of slagCrusts) {
        // Jagged dark crust body
        ctx.fillStyle = '#292524';
        ctx.strokeStyle = '#ea580c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y + c.h);
        ctx.lineTo(c.x + 8, c.y + 4);
        ctx.lineTo(c.x + c.w * 0.35, c.y + 10);
        ctx.lineTo(c.x + c.w * 0.55, c.y);
        ctx.lineTo(c.x + c.w - 8, c.y + 6);
        ctx.lineTo(c.x + c.w, c.y + c.h);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing magma crack
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(c.x + c.w * 0.25, c.y + c.h - 4);
        ctx.lineTo(c.x + c.w * 0.48, c.y + 8);
        ctx.lineTo(c.x + c.w * 0.7, c.y + c.h - 6);
        ctx.stroke();
    }
}

function drawPlayer() {
    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer / 5) % 2 === 0) {
        return;
    }
    // Movement spark trails
    for (let i = playerTrails.length - 1; i >= 0; i--) {
        const t = playerTrails[i];
        t.alpha -= 0.03;
        t.y -= 0.4;
        if (t.alpha <= 0) {
            playerTrails.splice(i, 1);
            continue;
        }
        ctx.fillStyle = `rgba(255, 160, 60, ${t.alpha})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
        ctx.fill();
    }

    const bob = player.onGround ? Math.sin(player.walkTime) * 2.5 : 0;
    const px = player.x;
    const py = player.y + bob;

    // Foundry suit body
    ctx.fillStyle = '#334155';
    ctx.fillRect(px + 4, py + 14, player.w - 8, player.h - 16);

    // Heat-resistant vest trim
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + 6, py + 18, player.w - 12, 6);

    // Helmet
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(px + player.w / 2, py + 10, 11, 0, Math.PI * 2);
    ctx.fill();

    // Glowing visor
    ctx.fillStyle = '#38bdf8';
    const visorX = player.facing === 1 ? px + player.w / 2 + 2 : px + player.w / 2 - 9;
    ctx.fillRect(visorX, py + 7, 7, 5);

    // Molten-slag sextant
    const sx = px + player.w / 2;
    const sy = py + player.h * 0.45;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(player.aimAngle);

    // Sextant arc & barrel
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, -4, 24, 8);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(6, 0, 11, -0.7, 0.7);
    ctx.stroke();

    // Glowing molten nozzle
    ctx.fillStyle = '#ff6b1a';
    ctx.beginPath();
    ctx.arc(24, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function updateSextant() {
    if (currentState !== GameState.PLAYING) return;

    const rotateLeft = keys['ArrowLeft'] || keys['KeyA'];
    const rotateRight = keys['ArrowRight'] || keys['KeyD'];

    if (rotateLeft) sextantAngle -= 0.03;
    if (rotateRight) sextantAngle += 0.03;

    if (mouse.down) {
        const cx = LOGICAL_WIDTH / 2;
        const cy = 280;
        sextantAngle = Math.atan2(mouse.y - cy, mouse.x - cx);
    }

    // Clamp to the graduated sextant arc range
    const minAngle = Math.PI * 0.18;
    const maxAngle = Math.PI * 0.82;
    if (sextantAngle < minAngle) sextantAngle = minAngle;
    if (sextantAngle > maxAngle) sextantAngle = maxAngle;

    // Rotate horizon mirrors with Q / E
    if (keys['KeyQ']) {
        mirrorAngle -= 0.025;
        AudioEngine.playMirrorTick();
    }
    if (keys['KeyE']) {
        mirrorAngle += 0.025;
        AudioEngine.playMirrorTick();
    }
    mirrorAngle = Math.max(-0.75, Math.min(0.75, mirrorAngle));
}

function updateShoalsAndAlignment() {
    if (currentState === GameState.PLAYING) {
        elapsedTime += 1 / 60;
        levelTimer = Math.max(0, levelTimer - 1 / 60);
        if (levelTimer <= 0) {
            setGameState(GameState.GAME_OVER, 'Time expired.');
            return;
        }
    }

    const speedScale = 1 + elapsedTime * (level === 1 ? 0.008 : 0.02);

    // Rising water-level mechanic in Level 2 (rises every 10 seconds)
    if (level === 2 && currentState === GameState.PLAYING) {
        waterTimer += 16.67;
        if (waterTimer >= 10000) {
            waterTimer = 0;
            waterLevelY = Math.max(360, waterLevelY - 45);
        }
        for (const l of controlLevers) {
            l.submerged = l.y >= waterLevelY;
        }
        if (controlLevers.every((l) => l.submerged)) {
            setGameState(GameState.GAME_OVER, 'Critical failure: All control levers submerged.');
            return;
        }
    }

    // Move active cooling slag crusts
    for (const c of slagCrusts) {
        if (c.vx !== 0) {
            c.x += c.vx * speedScale;
            if (c.x <= c.minX || c.x >= c.maxX) {
                c.vx *= -1;
            }
        }
    }

    // Move shoals back and forth
    for (const s of shoals) {
        s.x += s.speed * s.dir * speedScale;
        if (s.x < 80 || s.x + s.w > LOGICAL_WIDTH - 80) {
            s.dir *= -1;
        }
    }

    // Safe lane center is midpoint between the two shoals
    const leftEdge = shoals[0].x + shoals[0].w;
    const rightEdge = shoals[1].x;
    const laneCenterX = (leftEdge + rightEdge) / 2;

    // Map lane center offset from screen center to target mirror angle
    const offsetNorm = (laneCenterX - LOGICAL_WIDTH / 2) / (LOGICAL_WIDTH / 2);
    targetMirrorAngle = Math.max(-0.65, Math.min(0.65, offsetNorm * 0.75));
    isMirrorAligned = Math.abs(mirrorAngle - targetMirrorAngle) <= alignmentTolerance;

    if (currentState === GameState.PLAYING && isMirrorAligned) {
        const progressRate = level === 1 ? 0.55 : 0.35;
        laneProgress = Math.min(100, laneProgress + progressRate);
        score += 1;

        if (level >= 2 && sextantNodes.length > 1) {
            if (activeNodeIndex === 0 && laneProgress >= 50) {
                sextantNodes[0].aligned = true;
                activeNodeIndex = 1;
            } else if (activeNodeIndex === 1 && laneProgress >= 100) {
                sextantNodes[1].aligned = true;
            }
        }

        if (laneProgress >= 100) {
            laneProgress = 0;
            if (level >= MAX_LEVEL) {
                setGameState(GameState.VICTORY);
            } else {
                setGameState(GameState.LEVEL_COMPLETED);
            }
        }
    }
}

function drawSeaLaneAndShoals() {
    const leftEdge = shoals[0].x + shoals[0].w;
    const rightEdge = shoals[1].x;
    const laneCenterX = (leftEdge + rightEdge) / 2;

    // Navigation path between moving shoals
    ctx.save();
    if (isMirrorAligned) {
        // Revealed safe route
        const laneGrad = ctx.createLinearGradient(laneCenterX, 500, laneCenterX, 700);
        laneGrad.addColorStop(0, 'rgba(74, 222, 128, 0.05)');
        laneGrad.addColorStop(0.5, 'rgba(74, 222, 128, 0.28)');
        laneGrad.addColorStop(1, 'rgba(74, 222, 128, 0.42)');
        ctx.fillStyle = laneGrad;
        ctx.fillRect(laneCenterX - 42, 500, 84, 200);

        // Glowing lane borders
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.moveTo(laneCenterX - 42, 500);
        ctx.lineTo(laneCenterX - 42, 700);
        ctx.moveTo(laneCenterX + 42, 500);
        ctx.lineTo(laneCenterX + 42, 700);
        ctx.stroke();

        // Directional navigation chevrons
        ctx.setLineDash([]);
        ctx.fillStyle = '#86efac';
        ctx.font = 'bold 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('▼', laneCenterX, 535);
        ctx.fillText('▼', laneCenterX, 575);
        ctx.fillText('SAFE ROUTE', laneCenterX, 682);
    } else {
        // Hidden/unaligned route hint
        ctx.fillStyle = 'rgba(248, 113, 113, 0.45)';
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ALIGN MIRROR TO REVEAL ROUTE', LOGICAL_WIDTH / 2, 595);
    }
    ctx.restore();

    // Draw moving shoals
    for (const s of shoals) {
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.strokeRect(s.x, s.y, s.w, s.h);

        ctx.fillStyle = '#fca5a5';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('SHOAL', s.x + s.w / 2, s.y + s.h / 2);
    }
}

function drawSextantMechanism(time) {
    for (let idx = 0; idx < sextantNodes.length; idx++) {
        const node = sextantNodes[idx];
        const cx = node.x;
        const cy = node.y;
        const radius = node.radius;

        ctx.save();
        ctx.translate(cx, cy);

        // Node sequence badge for multi-node levels
        if (sextantNodes.length > 1) {
            const isActive = idx === activeNodeIndex;
            const isDone = node.aligned;
            ctx.fillStyle = isDone ? '#4ade80' : isActive ? '#fbbf24' : '#64748b';
            ctx.font = 'bold 12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(
                isDone ? `NODE ${idx + 1}: LOCKED` : isActive ? `NODE ${idx + 1}: ACTIVE` : `NODE ${idx + 1}: WAITING`,
                0,
                -radius - 14
            );
        }

    // Outer graduated sextant frame arc
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, radius, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();

    // Degree tick marks along the arc
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    for (let a = Math.PI * 0.18; a <= Math.PI * 0.82; a += Math.PI * 0.04) {
        const x1 = Math.cos(a) * (radius - 8);
        const y1 = Math.sin(a) * (radius - 8);
        const x2 = Math.cos(a) * (radius + 6);
        const y2 = Math.sin(a) * (radius + 6);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }

    // Counter-rotating inner alignment ring
    ctx.save();
    ctx.rotate(-time * 0.0005);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Rotating index arm (controlled by keyboard/mouse)
    ctx.save();
    ctx.rotate(sextantAngle);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-4, 0, 8, radius + 12);
    // Sighting prism at tip
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-8, radius - 6, 16, 10);
    // Sighting beam
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, radius + 40);
    ctx.stroke();
    ctx.restore();

    // Horizon mirrors (left & right angled reflective plates)
    const mirrors = [
        { x: -72, y: -28, angle: -0.45 + mirrorAngle },
        { x: 72, y: -28, angle: 0.45 - mirrorAngle }
    ];
    for (const m of mirrors) {
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);

        // Glowing mirror aura
        const mirrorGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
        mirrorGlow.addColorStop(0, isMirrorAligned ? 'rgba(74, 222, 128, 0.55)' : 'rgba(56, 189, 248, 0.35)');
        mirrorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = mirrorGlow;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-18, -5, 36, 10);
        ctx.fillStyle = isMirrorAligned ? '#4ade80' : 'rgba(56, 189, 248, 0.85)';
        ctx.fillRect(-15, -3, 30, 4);
        ctx.restore();
    }

    // Current mirror alignment readout
    const mirrorDeg = Math.round((mirrorAngle * 180) / Math.PI);
    const targetDeg = Math.round((targetMirrorAngle * 180) / Math.PI);
    const sign = mirrorDeg > 0 ? '+' : '';
    const tSign = targetDeg > 0 ? '+' : '';

    ctx.fillStyle = isMirrorAligned ? 'rgba(20, 83, 45, 0.9)' : 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = isMirrorAligned ? '#4ade80' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.fillRect(-105, -88, 210, 30);
    ctx.strokeRect(-105, -88, 210, 30);

    ctx.fillStyle = isMirrorAligned ? '#86efac' : '#e0f2fe';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const statusText = isMirrorAligned
        ? `ALIGNED (${sign}${mirrorDeg}°) - LANE CHARTED`
        : `MIRROR: ${sign}${mirrorDeg}° | TARGET: ${tSign}${targetDeg}°`;
    ctx.fillText(statusText, 0, -73);

    // Central control point (glowing molten-gold hub)
    const pulse = 1 + Math.sin(time * 0.005) * 0.12;
    const hubGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, 28 * pulse);
    hubGlow.addColorStop(0, '#fef08a');
    hubGlow.addColorStop(0.5, '#f59e0b');
    hubGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = hubGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 28 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    }
}

function drawControlLeversAndWater() {
    if (level !== 2) return;

    // Draw lower control levers
    for (const l of controlLevers) {
        ctx.save();
        ctx.fillStyle = l.submerged ? '#475569' : '#f59e0b';
        ctx.fillRect(l.x - 6, l.y - 24, 12, 24);
        ctx.fillStyle = l.submerged ? '#64748b' : '#fef08a';
        ctx.beginPath();
        ctx.arc(l.x, l.y - 26, 7, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = l.submerged ? '#94a3b8' : '#fde68a';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(l.submerged ? 'SUBMERGED' : l.label, l.x, l.y - 38);
        ctx.restore();
    }

    // Draw rising water level
    if (waterLevelY < LOGICAL_HEIGHT) {
        ctx.fillStyle = 'rgba(14, 165, 233, 0.32)';
        ctx.fillRect(0, waterLevelY, LOGICAL_WIDTH, LOGICAL_HEIGHT - waterLevelY);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, waterLevelY);
        ctx.lineTo(LOGICAL_WIDTH, waterLevelY);
        ctx.stroke();
    }
}

function render(time = 0) {
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.save();
    if (shakeFrames > 0) {
        shakeFrames -= 1;
        ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    }

    updatePlayer(16);
    updateSextant();
    updateShoalsAndAlignment();
    drawMetalWalls();
    drawPipes();
    drawMachinery(time);
    drawSextantMechanism(time);
    drawPlatforms();
    drawSlagCrusts();
    drawMoltenLava(time);
    drawControlLeversAndWater();
    drawSeaLaneAndShoals();
    drawPlayer();
    drawHUD();
    ctx.restore();

    requestAnimationFrame(render);
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'KeyR' && currentState !== GameState.START_SCREEN) {
        resetGame();
        setGameState(GameState.PLAYING);
    }
});
window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
});
canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
    mouse.y = ((e.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;
});
canvas.addEventListener('mousedown', () => {
    mouse.down = true;
});
window.addEventListener('mouseup', () => {
    mouse.down = false;
});
canvas.addEventListener('wheel', (e) => {
    if (currentState !== GameState.PLAYING) return;
    e.preventDefault();
    mirrorAngle += e.deltaY * 0.001;
    mirrorAngle = Math.max(-0.75, Math.min(0.75, mirrorAngle));
}, { passive: false });
window.addEventListener('DOMContentLoaded', () => {
    resizeCanvas();
    requestAnimationFrame(render);

    const startBtn = document.getElementById('start-btn');
    const stateBtn = document.getElementById('state-action-btn');

    if (startBtn) {
        startBtn.addEventListener('click', () => {
            AudioEngine.startFoundryAmbience();
            setGameState(GameState.PLAYING);
        });
    }

    if (stateBtn) {
        stateBtn.addEventListener('click', () => {
            if (currentState === GameState.LEVEL_COMPLETED) {
                level += 1;
                configureLevel(level);
                setGameState(GameState.PLAYING);
            } else if (currentState === GameState.GAME_OVER || currentState === GameState.VICTORY) {
                resetGame();
                setGameState(GameState.PLAYING);
            }
        });
    }
});
