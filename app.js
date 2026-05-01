/* APP.JS — Visualization & Controller */
(function () {
  'use strict';

  // ---- STATE ----
  let trajectory = null, params = null, equilibria = null, curves = null;
  let animT = 0, playing = false, speed = 1, animId = null;
  let rotX = -0.55, rotY = 0.65, dragging = false, lastMouse = { x: 0, y: 0 };

  // ---- SELECTIONS ----
  function getSelections() {
    const s = {};
    ['shock','regime','portfolio','reserves','banking','production','vulnerability','policy'].forEach(b => {
      const el = document.querySelector(`input[name="${b}"]:checked`);
      s[b] = el ? el.value : null;
    });
    return s;
  }

  function setSelections(sc) {
    Object.entries(sc).forEach(([k, v]) => {
      if (k === 'label' || k === 'trajectoryType') return;
      const r = document.querySelector(`input[name="${k}"][value="${v}"]`);
      if (r) r.checked = true;
    });
  }

  // ---- SIMULATE ----
  function simulate() {
    const sel = getSelections();
    params = Engine.compileParams(sel);
    equilibria = Engine.computeEquilibria(params);
    trajectory = Engine.generateTrajectory(params, equilibria.E0, equilibria.E1);
    curves = Engine.getCurves(params, equilibria);
    animT = 0;
    document.getElementById('time-slider').value = 0;

    // Narrative
    document.getElementById('explanation-text').innerHTML = Engine.buildNarrative(sel);

    // Causal chain
    const chain = Engine.getCausalChain(sel);
    const cc = document.getElementById('causal-chain');
    cc.innerHTML = chain.map((n, i) =>
      `<span class="chain-node" data-idx="${i}">${n}</span>` +
      (i < chain.length - 1 ? '<span class="chain-arrow">→</span>' : '')
    ).join('');

    drawAll();
  }

  // ---- 3D PROJECTION HELPERS ----
  function project3D(x, y, z, cx, cy, scale) {
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    const y1 = y * cosX - z1 * sinX;
    const z2 = y * sinX + z1 * cosX;
    const persp = 600 / (600 + z2);
    return { px: cx + x1 * scale * persp, py: cy - y1 * scale * persp, depth: z2 };
  }

  function norm(v, e0v, e1v, range) {
    const lo = Math.min(e0v, e1v) - Math.abs(e1v - e0v) * 0.8 - 0.05;
    const hi = Math.max(e0v, e1v) + Math.abs(e1v - e0v) * 0.8 + 0.05;
    return ((v - lo) / (hi - lo) - 0.5) * range;
  }

  // ---- DRAW 3D ----
  function draw3D() {
    const canvas = document.getElementById('canvas3d');
    const cont = document.getElementById('viz3d-container');
    canvas.width = cont.clientWidth * (window.devicePixelRatio || 1);
    canvas.height = cont.clientHeight * (window.devicePixelRatio || 1);
    canvas.style.width = cont.clientWidth + 'px';
    canvas.style.height = cont.clientHeight + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
    const W = cont.clientWidth, H = cont.clientHeight;
    const cx = W / 2, cy = H / 2;
    const sc = Math.min(W, H) * 0.32;

    ctx.clearRect(0, 0, W, H);
    if (!trajectory) {
      ctx.fillStyle = '#6b72a0';
      ctx.font = '14px "Space Grotesk"';
      ctx.textAlign = 'center';
      ctx.fillText('Presione Simular para visualizar la trayectoria', cx, cy);
      return;
    }

    const E0 = equilibria.E0, E1 = equilibria.E1;
    const boxR = 1.1;

    // Normalize trajectory to [-boxR, boxR]
    const pts3 = trajectory.map(p => ({
      x: norm(p.z, E0.z, E1.z, boxR * 2),
      y: norm(p.iL, E0.iL, E1.iL, boxR * 2),
      z: norm(p.R, E0.R, E1.R, boxR * 2),
    }));

    // Draw bounding box edges
    const corners = [];
    for (let ix = -1; ix <= 1; ix += 2)
      for (let iy = -1; iy <= 1; iy += 2)
        for (let iz = -1; iz <= 1; iz += 2)
          corners.push({ x: ix * boxR, y: iy * boxR, z: iz * boxR });

    const edges = [[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
    ctx.strokeStyle = 'rgba(80,100,200,0.12)';
    ctx.lineWidth = 1;
    edges.forEach(([a, b]) => {
      const pa = project3D(corners[a].x, corners[a].y, corners[a].z, cx, cy, sc);
      const pb = project3D(corners[b].x, corners[b].y, corners[b].z, cx, cy, sc);
      ctx.beginPath(); ctx.moveTo(pa.px, pa.py); ctx.lineTo(pb.px, pb.py); ctx.stroke();
    });

    // Axis labels at ends
    const axEnds = [
      { p: { x: boxR * 1.2, y: 0, z: 0 }, label: 'z' },
      { p: { x: 0, y: boxR * 1.2, z: 0 }, label: 'iL' },
      { p: { x: 0, y: 0, z: boxR * 1.2 }, label: 'R*' },
    ];
    ctx.font = '12px "JetBrains Mono"';
    ctx.fillStyle = '#6b72a0';
    ctx.textAlign = 'center';
    axEnds.forEach(a => {
      const pr = project3D(a.p.x, a.p.y, a.p.z, cx, cy, sc);
      ctx.fillText(a.label, pr.px, pr.py);
    });

    // Draw projection shadows on back planes
    const maxI = Math.floor(animT * (pts3.length - 1));
    const drawProjection = (getCoords, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      for (let i = 0; i <= maxI && i < pts3.length; i++) {
        const c = getCoords(pts3[i]);
        const pr = project3D(c.x, c.y, c.z, cx, cy, sc);
        i === 0 ? ctx.moveTo(pr.px, pr.py) : ctx.lineTo(pr.px, pr.py);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    // z-iL projection (back wall z-plane)
    drawProjection(p => ({ x: p.x, y: p.y, z: -boxR }), '#38bdf8');
    // t-R* projection (bottom plane)
    drawProjection(p => ({ x: p.x, y: -boxR, z: p.z }), '#4ade80');
    // iL-R* projection (side wall)
    drawProjection(p => ({ x: -boxR, y: p.y, z: p.z }), '#f472b6');

    // Draw main 3D trajectory
    ctx.lineWidth = 2.5;
    for (let i = 1; i <= maxI && i < pts3.length; i++) {
      const t = i / pts3.length;
      const r = Math.round(56 + t * 188);
      const g = Math.round(189 - t * 75);
      const b2 = Math.round(248 - t * 62);
      ctx.strokeStyle = `rgb(${r},${g},${b2})`;
      ctx.beginPath();
      const p1 = project3D(pts3[i - 1].x, pts3[i - 1].y, pts3[i - 1].z, cx, cy, sc);
      const p2 = project3D(pts3[i].x, pts3[i].y, pts3[i].z, cx, cy, sc);
      ctx.moveTo(p1.px, p1.py);
      ctx.lineTo(p2.px, p2.py);
      ctx.stroke();
    }

    // E0 point
    const e0p = project3D(pts3[0].x, pts3[0].y, pts3[0].z, cx, cy, sc);
    ctx.beginPath(); ctx.arc(e0p.px, e0p.py, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.font = '11px "JetBrains Mono"'; ctx.fillStyle = '#ffffff';
    ctx.fillText('E₀', e0p.px + 10, e0p.py - 8);

    // E1 point
    if (maxI >= pts3.length - 5) {
      const e1p = project3D(pts3[pts3.length - 1].x, pts3[pts3.length - 1].y, pts3[pts3.length - 1].z, cx, cy, sc);
      ctx.beginPath(); ctx.arc(e1p.px, e1p.py, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15'; ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.fillText('E₁', e1p.px + 10, e1p.py - 8);
    }

    // Current point (animated dot with glow)
    if (maxI > 0 && maxI < pts3.length) {
      const cur = pts3[maxI];
      const cp = project3D(cur.x, cur.y, cur.z, cx, cy, sc);
      // Glow
      const grd = ctx.createRadialGradient(cp.px, cp.py, 0, cp.px, cp.py, 18);
      grd.addColorStop(0, 'rgba(91,140,255,0.6)');
      grd.addColorStop(1, 'rgba(91,140,255,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cp.px, cp.py, 18, 0, Math.PI * 2); ctx.fill();
      // Dot
      ctx.beginPath(); ctx.arc(cp.px, cp.py, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#5b8cff'; ctx.fill();

      // Projection dots
      const projDots = [
        { x: cur.x, y: cur.y, z: -boxR, col: '#38bdf8' },
        { x: cur.x, y: -boxR, z: cur.z, col: '#4ade80' },
        { x: -boxR, y: cur.y, z: cur.z, col: '#f472b6' },
      ];
      projDots.forEach(d => {
        const dp = project3D(d.x, d.y, d.z, cx, cy, sc);
        // Dashed line from dot to projection
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = d.col + '40';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cp.px, cp.py); ctx.lineTo(dp.px, dp.py); ctx.stroke();
        ctx.setLineDash([]);
        // Projection dot
        ctx.beginPath(); ctx.arc(dp.px, dp.py, 3, 0, Math.PI * 2);
        ctx.fillStyle = d.col; ctx.globalAlpha = 0.7; ctx.fill(); ctx.globalAlpha = 1;
      });
    }
  }

  // ---- DRAW MM-NN-BB ----
  function drawMMNNBB() {
    const canvas = document.getElementById('mmnnbb-canvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!curves) return;

    const pad = 40;
    const plotW = W - pad * 2, plotH = H - pad * 2;

    // Ranges
    const zMin = 0.4, zMax = 1.7, iLMin = -0.02, iLMax = 0.22;
    const toX = z => pad + (z - zMin) / (zMax - zMin) * plotW;
    const toY = iL => pad + plotH - (iL - iLMin) / (iLMax - iLMin) * plotH;

    // Axes
    ctx.strokeStyle = 'rgba(80,100,200,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad, pad); ctx.lineTo(pad, H - pad); ctx.lineTo(W - pad, H - pad); ctx.stroke();
    ctx.fillStyle = '#6b72a0'; ctx.font = '11px "JetBrains Mono"';
    ctx.fillText('z', W - pad + 5, H - pad + 4);
    ctx.fillText('iL', pad - 5, pad - 8);

    // Draw curve helper
    const drawCurve = (data, color, dashed, lw) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw || 2;
      ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath();
      let started = false;
      data.forEach(p => {
        const x = toX(p.z), y = toY(p.iL);
        if (y < pad - 5 || y > H - pad + 5) return;
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };

    // Original curves (dashed)
    drawCurve(curves.MM0, '#38bdf8', true, 1.2);
    drawCurve(curves.NN0, '#f472b6', true, 1.2);
    drawCurve(curves.BB0, '#4ade80', true, 1.2);

    // Shifted curves (solid)
    drawCurve(curves.MM1, '#38bdf8', false, 2.2);
    drawCurve(curves.NN1, '#f472b6', false, 2.2);
    drawCurve(curves.BB1, '#4ade80', false, 2.2);

    // Labels
    ctx.font = 'bold 12px "Space Grotesk"';
    ctx.fillStyle = '#38bdf8'; ctx.fillText('MM', toX(1.5), toY(0.12) - 6);
    ctx.fillStyle = '#f472b6'; ctx.fillText('NN', toX(0.55), toY(0.04) - 6);
    ctx.fillStyle = '#4ade80'; ctx.fillText('BB', toX(1.4), toY(0.04) - 6);

    // E0 point
    const E0 = equilibria.E0;
    const e0x = toX(E0.z), e0y = toY(E0.iL);
    ctx.beginPath(); ctx.arc(e0x, e0y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '11px "JetBrains Mono"';
    ctx.fillText('E₀', e0x + 8, e0y - 6);

    // E1 point
    const E1 = equilibria.E1;
    const e1x = toX(E1.z), e1y = toY(E1.iL);
    ctx.beginPath(); ctx.arc(e1x, e1y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillText('E₁', e1x + 8, e1y - 6);

    // Arrow from E0 to E1
    ctx.strokeStyle = 'rgba(250,204,21,0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(e0x, e0y); ctx.lineTo(e1x, e1y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // ---- DRAW 2D PROJECTIONS ----
  function draw2DProjection(canvasId, getX, getY, xlabel, ylabel, color) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !trajectory) return;
    const dpr = window.devicePixelRatio || 1;
    const parent = canvas.parentElement;
    const W = Math.max(200, parent.clientWidth - 24);
    const H = Math.max(120, parent.clientHeight - 32);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = 'rgba(10,12,30,0.5)';
    ctx.fillRect(0, 0, W, H);

    const pad = 8;
    const vals = trajectory.map(p => ({ x: getX(p), y: getY(p) }));
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    vals.forEach(v => {
      if (v.x < xMin) xMin = v.x; if (v.x > xMax) xMax = v.x;
      if (v.y < yMin) yMin = v.y; if (v.y > yMax) yMax = v.y;
    });
    const xPad = (xMax - xMin) * 0.15 + 0.01, yPad = (yMax - yMin) * 0.15 + 0.005;
    xMin -= xPad; xMax += xPad; yMin -= yPad; yMax += yPad;

    const toX = v => pad + (v - xMin) / (xMax - xMin) * (W - pad * 2);
    const toY = v => pad + (H - pad * 2) - (v - yMin) / (yMax - yMin) * (H - pad * 2);

    // Grid
    ctx.strokeStyle = 'rgba(80,100,200,0.1)';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const y = pad + i * (H - pad * 2) / 4;
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
      const x = pad + i * (W - pad * 2) / 4;
      ctx.beginPath(); ctx.moveTo(x, pad); ctx.lineTo(x, H - pad); ctx.stroke();
    }

    // Full trajectory ghost
    ctx.strokeStyle = color + '20';
    ctx.lineWidth = 1;
    ctx.beginPath();
    vals.forEach((v, i) => {
      const x = toX(v.x), y = toY(v.y);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Animated trail
    const maxI = Math.floor(animT * (vals.length - 1));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i <= maxI && i < vals.length; i++) {
      const x = toX(vals[i].x), y = toY(vals[i].y);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Current dot with glow
    if (maxI > 0 && maxI < vals.length) {
      const cur = vals[maxI];
      const cx = toX(cur.x), cy = toY(cur.y);
      const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, 10);
      grd.addColorStop(0, color + '80');
      grd.addColorStop(1, color + '00');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
    }

    // E0 dot
    ctx.beginPath(); ctx.arc(toX(vals[0].x), toY(vals[0].y), 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    // E1 dot
    const last = vals[vals.length - 1];
    ctx.beginPath(); ctx.arc(toX(last.x), toY(last.y), 3, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15'; ctx.fill();

    // Labels
    ctx.font = '9px "JetBrains Mono"';
    ctx.fillStyle = '#6b72a0';
    ctx.textAlign = 'left';
    ctx.fillText(ylabel, pad + 2, pad + 10);
    ctx.textAlign = 'right';
    ctx.fillText(xlabel, W - pad - 2, H - pad - 2);
  }

  function drawProjections() {
    draw2DProjection('proj-z-il', p => p.z, p => p.iL, 'z', 'iL', '#a78bfa');
    draw2DProjection('proj-t-r', p => p.t, p => p.R, 't', 'R*', '#4ade80');
    draw2DProjection('proj-t-ms', p => p.t, p => p.Ms, 't', 'Ms', '#38bdf8');
    draw2DProjection('proj-yx-yn', p => p.YX, p => p.YN, 'Yx', 'Yn', '#fb923c');
  }

  // ---- UPDATE CAUSAL CHAIN ----
  function updateChain() {
    const nodes = document.querySelectorAll('.chain-node');
    const total = nodes.length;
    if (!total) return;
    nodes.forEach((n, i) => {
      const threshold = i / total;
      n.classList.toggle('active', animT >= threshold && animT < threshold + 1 / total + 0.05);
      n.classList.toggle('done', animT >= threshold + 1 / total + 0.05);
    });
  }

  // ---- DRAW ALL ----
  function drawAll() {
    draw3D();
    drawMMNNBB();
    drawProjections();
    updateChain();
    const tDisp = trajectory ? (animT * 10).toFixed(2) : '0.00';
    document.getElementById('time-display').textContent = `t = ${tDisp}`;
  }

  // ---- ANIMATION LOOP ----
  function tick() {
    if (!playing || !trajectory) return;
    animT += 0.003 * speed;
    if (animT >= 1) { animT = 1; playing = false; updatePlayBtns(); }
    document.getElementById('time-slider').value = animT;
    drawAll();
    if (playing) animId = requestAnimationFrame(tick);
  }

  function updatePlayBtns() {
    document.getElementById('play-btn').classList.toggle('active', playing);
    document.getElementById('pause-btn').classList.toggle('active', !playing && animT > 0);
  }

  // ---- MOUSE DRAG ROTATION ----
  function initDrag() {
    const c = document.getElementById('canvas3d');
    c.addEventListener('mousedown', e => { dragging = true; lastMouse = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('mousemove', e => {
      if (!dragging) return;
      rotY += (e.clientX - lastMouse.x) * 0.008;
      rotX += (e.clientY - lastMouse.y) * 0.008;
      rotX = Math.max(-1.2, Math.min(0.3, rotX));
      lastMouse = { x: e.clientX, y: e.clientY };
      if (trajectory) drawAll();
    });
    window.addEventListener('mouseup', () => { dragging = false; });
  }

  // ---- INIT ----
  function init() {
    // Accordion toggles
    document.querySelectorAll('.block-header').forEach(btn => {
      btn.addEventListener('click', () => {
        const opts = btn.nextElementSibling;
        const open = opts.classList.toggle('open');
        btn.setAttribute('aria-expanded', open);
      });
    });

    // Scenarios
    document.querySelectorAll('.scenario-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.scenario-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const sc = Engine.SCENARIOS[btn.dataset.scenario];
        if (sc) { setSelections(sc); simulate(); playAnim(); }
      });
    });

    // Run button
    document.getElementById('run-btn').addEventListener('click', () => {
      document.querySelectorAll('.scenario-btn').forEach(b => b.classList.remove('active'));
      simulate();
      playAnim();
    });

    // Playback
    document.getElementById('play-btn').addEventListener('click', playAnim);
    document.getElementById('pause-btn').addEventListener('click', () => {
      playing = false; updatePlayBtns();
    });
    document.getElementById('reset-btn').addEventListener('click', () => {
      playing = false; animT = 0;
      document.getElementById('time-slider').value = 0;
      updatePlayBtns(); drawAll();
    });
    document.getElementById('time-slider').addEventListener('input', e => {
      animT = parseFloat(e.target.value);
      playing = false; updatePlayBtns(); drawAll();
    });
    document.getElementById('speed-slider').addEventListener('input', e => {
      speed = parseFloat(e.target.value);
    });

    initDrag();
    window.addEventListener('resize', () => { if (trajectory) drawAll(); });

    // Initial draw
    draw3D();
  }

  function playAnim() {
    if (animT >= 1) animT = 0;
    playing = true; updatePlayBtns();
    animId = requestAnimationFrame(tick);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
