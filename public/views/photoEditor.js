import { esc } from '../api.js';
import { showErrorNotice } from '../notice.js';

export function loadImageElement(srcUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image file. Please try a JPEG, PNG, or WebP photo.'));
    img.src = srcUrl;
  });
}

function sanitizeJpgFilename(rawName) {
  const base = String(rawName || 'kitten-photo')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'kitten-photo';
  return `${base}.jpg`;
}

export function openPhotoEditorModal({ slotEl, source, filename, catName, onConfirm, onCancel }) {
  let objectUrl = null;
  const isFile = source instanceof File || source instanceof Blob;
  const imgSrc = isFile ? (objectUrl = URL.createObjectURL(source)) : source;
  const outFilename = sanitizeJpgFilename(filename || (isFile ? source.name : catName));

  let rot = 0; // 0, 90, 180, 270
  let flipX = false;
  let fitMode = 'cover'; // 'cover' (Fill 4:3) | 'contain' (Fit Whole)
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let img = null;

  slotEl.innerHTML = `
    <div class="modal-backdrop" id="crop-backdrop">
      <div class="modal-box" style="max-width:680px;">
        <div class="modal-header">
          <div>
            <h2 style="font-size:24px;">Crop &amp; Rotate Photo — ${esc(catName)}</h2>
            <p class="muted" style="margin:4px 0 0 0; font-size:13px;">Drag image to reposition inside the 4:3 catalog frame.</p>
          </div>
          <button type="button" id="crop-cancel-btn" class="btn btn-quiet btn-sm">Cancel</button>
        </div>

        <div id="crop-error"></div>

        <div class="crop-stage">
          <canvas id="crop-canvas" width="960" height="720" class="crop-canvas"></canvas>
        </div>

        <div class="crop-toolbar">
          <button type="button" id="crop-rot-left" class="btn btn-quiet btn-sm">Rotate -90&deg;</button>
          <button type="button" id="crop-rot-right" class="btn btn-quiet btn-sm">Rotate +90&deg;</button>
          <button type="button" id="crop-flip-x" class="btn btn-quiet btn-sm">Flip</button>
          <button type="button" id="crop-fit-mode" class="btn btn-quiet btn-sm">Mode: Fill 4:3</button>
          <button type="button" id="crop-reset" class="btn btn-quiet btn-sm">Reset</button>
        </div>

        <div class="crop-zoom-row">
          <label for="crop-zoom" style="min-width:92px;">Zoom (<span id="crop-zoom-val" class="tabular">1.00</span>&times;)</label>
          <input type="range" id="crop-zoom" min="1" max="3" step="0.02" value="1" />
        </div>

        <div style="margin-top:20px; display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap;">
          <button type="button" id="crop-cancel-bottom" class="btn btn-quiet">Cancel</button>
          <button type="button" id="crop-apply-btn" class="btn btn-primary" disabled>Apply &amp; Upload</button>
        </div>
      </div>
    </div>
  `;

  const canvas = document.getElementById('crop-canvas');
  const ctx = canvas.getContext('2d');
  const zoomInput = document.getElementById('crop-zoom');
  const zoomValEl = document.getElementById('crop-zoom-val');
  const fitModeBtn = document.getElementById('crop-fit-mode');
  const applyBtn = document.getElementById('crop-apply-btn');
  const errEl = document.getElementById('crop-error');

  function cleanup() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    slotEl.innerHTML = '';
  }

  function clampPan(w, h) {
    if (!img) return;
    const isSwapped = rot % 180 !== 0;
    const rotW = isSwapped ? img.naturalHeight : img.naturalWidth;
    const rotH = isSwapped ? img.naturalWidth : img.naturalHeight;
    const baseScale = fitMode === 'cover' ? Math.max(w / rotW, h / rotH) : Math.min(w / rotW, h / rotH);
    const scale = baseScale * zoom;
    const drawW = rotW * scale;
    const drawH = rotH * scale;
    const maxPanX = Math.max(0.45, Math.abs(drawW - w) / (2 * w) + 0.15);
    const maxPanY = Math.max(0.45, Math.abs(drawH - h) / (2 * h) + 0.15);
    panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
    panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
  }

  function renderToCanvas(targetCtx, w, h) {
    targetCtx.fillStyle = '#FFFFFF';
    targetCtx.fillRect(0, 0, w, h);
    if (!img) return;

    clampPan(w, h);
    const isSwapped = rot % 180 !== 0;
    const rotW = isSwapped ? img.naturalHeight : img.naturalWidth;
    const rotH = isSwapped ? img.naturalWidth : img.naturalHeight;
    const baseScale = fitMode === 'cover' ? Math.max(w / rotW, h / rotH) : Math.min(w / rotW, h / rotH);
    const scale = baseScale * zoom;

    targetCtx.save();
    targetCtx.translate(w / 2 + panX * w, h / 2 + panY * h);
    targetCtx.rotate((rot * Math.PI) / 180);
    targetCtx.scale(flipX ? -scale : scale, scale);
    targetCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    targetCtx.restore();
  }

  function redraw() {
    renderToCanvas(ctx, canvas.width, canvas.height);
    // Subtle rule-of-thirds hairlines on preview only (not baked into export)
    ctx.save();
    ctx.strokeStyle = 'rgba(20, 20, 19, 0.18)';
    ctx.lineWidth = 1;
    for (const frac of [1 / 3, 2 / 3]) {
      const gx = Math.round(canvas.width * frac) + 0.5;
      const gy = Math.round(canvas.height * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, canvas.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(canvas.width, gy);
      ctx.stroke();
    }
    ctx.restore();
    zoomValEl.textContent = zoom.toFixed(2);
    fitModeBtn.textContent = fitMode === 'cover' ? 'Mode: Fill 4:3' : 'Mode: Fit Whole';
  }

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    if (!img) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || !img) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    panX += dx / rect.width;
    panY += dy / rect.height;
    redraw();
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  document.getElementById('crop-rot-left').addEventListener('click', () => {
    rot = (rot + 270) % 360;
    panX = 0;
    panY = 0;
    redraw();
  });
  document.getElementById('crop-rot-right').addEventListener('click', () => {
    rot = (rot + 90) % 360;
    panX = 0;
    panY = 0;
    redraw();
  });
  document.getElementById('crop-flip-x').addEventListener('click', () => {
    flipX = !flipX;
    redraw();
  });
  fitModeBtn.addEventListener('click', () => {
    fitMode = fitMode === 'cover' ? 'contain' : 'cover';
    panX = 0;
    panY = 0;
    redraw();
  });
  document.getElementById('crop-reset').addEventListener('click', () => {
    rot = 0;
    flipX = false;
    fitMode = 'cover';
    zoom = 1;
    panX = 0;
    panY = 0;
    zoomInput.value = '1';
    redraw();
  });
  zoomInput.addEventListener('input', () => {
    zoom = Number(zoomInput.value) || 1;
    redraw();
  });

  const handleCancel = () => {
    cleanup();
    if (onCancel) onCancel();
  };
  document.getElementById('crop-cancel-btn').addEventListener('click', handleCancel);
  document.getElementById('crop-cancel-bottom').addEventListener('click', handleCancel);

  applyBtn.addEventListener('click', async () => {
    if (!img) return;
    applyBtn.disabled = true;
    applyBtn.textContent = 'Uploading...';

    const outCanvas = document.createElement('canvas');
    outCanvas.width = 1200;
    outCanvas.height = 900;
    const outCtx = outCanvas.getContext('2d');
    renderToCanvas(outCtx, 1200, 900);
    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.88);

    cleanup();
    await onConfirm({ filename: outFilename, data_base64: dataUrl });
  });

  loadImageElement(imgSrc)
    .then((loaded) => {
      img = loaded;
      applyBtn.disabled = false;
      redraw();
    })
    .catch((err) => {
      showErrorNotice(errEl, err.message);
    });
}
