const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

function init() {
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#f0f0f0';
    ctx.font = '20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Crucible Sextant initialized', canvas.width / 2, canvas.height / 2);
}

window.addEventListener('DOMContentLoaded', init);
