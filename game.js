const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;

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

    render();
}

function render() {
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Background
    ctx.fillStyle = '#161a23';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Top HUD bar
    ctx.fillStyle = '#1f2533';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 64);
    ctx.strokeStyle = '#2c3446';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.lineTo(LOGICAL_WIDTH, 64);
    ctx.stroke();

    // HUD labels
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('CRUCIBLE SEXTANT', 24, 32);

    ctx.textAlign = 'right';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('SCORE: 0   |   WAVE: 1', LOGICAL_WIDTH - 24, 32);

    // Playfield border
    const margin = 24;
    const playTop = 64 + margin;
    const playWidth = LOGICAL_WIDTH - margin * 2;
    const playHeight = LOGICAL_HEIGHT - playTop - margin;

    ctx.strokeStyle = '#2c3446';
    ctx.lineWidth = 2;
    ctx.strokeRect(margin, playTop, playWidth, playHeight);

    // Center marker
    ctx.fillStyle = '#64748b';
    ctx.font = '18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('2D Playfield (1280 × 720)', LOGICAL_WIDTH / 2, playTop + playHeight / 2);
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('DOMContentLoaded', resizeCanvas);
