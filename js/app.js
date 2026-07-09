/**
 * Additive Manufacturing Pricing Engine – UI & State Management
 */

const App = (() => {

  /* ── State ─────────────────────────────────────────────── */
  const state = {
    machines:        [],
    quotes:          [],
    deliverySheets:  [],
    editingMachineId: null,
  };

  /* ── Quote State ────────────────────────────────────────── */
  let quoteNextPartId = 1;
  const quotePartIds  = [];

  /* ── Persistence ────────────────────────────────────────── */
  function save() {
    localStorage.setItem('amp_data', JSON.stringify({
      machines: state.machines, quotes: state.quotes, deliverySheets: state.deliverySheets,
    }));
  }

  function load() {
    try {
      const raw = localStorage.getItem('amp_data');
      if (raw) {
        const d = JSON.parse(raw);
        state.machines       = d.machines       || [];
        state.quotes         = d.quotes         || [];
        state.deliverySheets = d.deliverySheets || [];
      }
    } catch (e) { console.warn('Failed to load saved data', e); }
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ── Quote field helpers ────────────────────────────────── */
  const gv  = id => parseFloat(document.getElementById(id)?.value) || 0;
  const gs  = id => (document.getElementById(id)?.value || '').trim();
  const fmtQ = n => '$' + (parseFloat(n) || 0).toFixed(2);

  /* ── Tab Navigation ─────────────────────────────────────── */
  function switchTab(name) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    document.querySelector(`nav button[data-tab="${name}"]`).classList.add('active');

    const vb = document.getElementById('view-btn');
    if (vb) vb.style.display = name === 'quote' ? '' : 'none';

    if (name === 'quote')       { calc(); }
    if (name === 'maintenance') { refreshMaintMachineSelect(); }
    if (name === 'history')     { renderHistory(); }
    if (name === 'delivery')    { renderDeliveryList(); }
  }

  /* ── Machine Modal ──────────────────────────────────────── */
  function openMachineModal(id) {
    state.editingMachineId = id || null;
    const modal = document.getElementById('machine-modal');
    const isEdit = !!id;
    document.getElementById('machine-modal-title').textContent = isEdit ? 'Edit Machine' : 'Add Machine';

    if (isEdit) {
      const m = state.machines.find(x => x.id === id);
      if (!m) return;
      document.getElementById('m-id').value           = m.id;
      document.getElementById('m-name').value         = m.name;
      document.getElementById('m-type').value         = m.type;
      document.getElementById('m-purchase').value     = m.purchasePrice || '';
      document.getElementById('m-install').value      = m.installationCost || '';
      document.getElementById('m-residual').value     = m.residualValue || '';
      document.getElementById('m-lifespan').value     = m.expectedLifespanHours || '';
      document.getElementById('m-hours-used').value   = m.hoursUsed || '';
      document.getElementById('m-power').value        = m.powerConsumptionKw || '';
      document.getElementById('m-op-rate').value      = m.operatorRate || '';
      document.getElementById('m-annual-hrs').value   = m.annualOperatingHours || '';
      document.getElementById('m-maint-budget').value = m.annualMaintenanceBudget || '';
    } else {
      ['m-id','m-name','m-purchase','m-install','m-residual','m-lifespan','m-hours-used',
       'm-power','m-op-rate','m-annual-hrs','m-maint-budget'].forEach(id => {
        document.getElementById(id).value = '';
      });
      document.getElementById('m-type').value = 'FDM';
    }
    updateAmortPreview();
    modal.classList.add('open');
    ['m-purchase','m-install','m-residual','m-lifespan'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateAmortPreview);
    });
  }

  function closeMachineModal() {
    document.getElementById('machine-modal').classList.remove('open');
  }

  function updateAmortPreview() {
    const purchase = parseFloat(document.getElementById('m-purchase').value) || 0;
    const install  = parseFloat(document.getElementById('m-install').value)  || 0;
    const residual = parseFloat(document.getElementById('m-residual').value) || 0;
    const lifespan = parseFloat(document.getElementById('m-lifespan').value) || 0;
    const budget   = parseFloat(document.getElementById('m-maint-budget').value) || 0;
    const annHrs   = parseFloat(document.getElementById('m-annual-hrs').value) || 2000;
    const prev     = document.getElementById('m-amort-preview');
    if (lifespan > 0) {
      const amortPerHr = (purchase + install - residual) / lifespan;
      const maintPerHr = budget / annHrs;
      prev.innerHTML = `Amort: <b>${PricingEngine.fmt(amortPerHr)}/hr</b> &nbsp;|&nbsp; Maint: <b>${PricingEngine.fmt(maintPerHr)}/hr</b>`;
    } else {
      prev.textContent = '—';
    }
  }

  function onMachineTypeChange() {}

  function saveMachine() {
    const name    = document.getElementById('m-name').value.trim();
    const type    = document.getElementById('m-type').value;
    const lifespan = parseFloat(document.getElementById('m-lifespan').value);
    if (!name)                    { alert('Please enter a machine name.'); return; }
    if (!lifespan || lifespan<=0) { alert('Expected lifespan must be greater than 0.'); return; }

    const machine = {
      id:                      state.editingMachineId || uid(),
      name, type,
      purchasePrice:           parseFloat(document.getElementById('m-purchase').value)     || 0,
      installationCost:        parseFloat(document.getElementById('m-install').value)      || 0,
      residualValue:           parseFloat(document.getElementById('m-residual').value)     || 0,
      expectedLifespanHours:   lifespan,
      hoursUsed:               parseFloat(document.getElementById('m-hours-used').value)   || 0,
      powerConsumptionKw:      parseFloat(document.getElementById('m-power').value)        || 0,
      operatorRate:            parseFloat(document.getElementById('m-op-rate').value)      || 0,
      annualOperatingHours:    parseFloat(document.getElementById('m-annual-hrs').value)   || 2000,
      annualMaintenanceBudget: parseFloat(document.getElementById('m-maint-budget').value) || 0,
      maintenanceLog: [],
    };

    if (state.editingMachineId) {
      const idx = state.machines.findIndex(m => m.id === state.editingMachineId);
      if (idx !== -1) {
        machine.maintenanceLog = state.machines[idx].maintenanceLog || [];
        state.machines[idx] = machine;
      }
    } else {
      state.machines.push(machine);
    }
    save();
    closeMachineModal();
    renderMachines();
    refreshMachineSelects();
  }

  function deleteMachine(id) {
    if (!confirm('Delete this machine? Its maintenance log will also be removed.')) return;
    state.machines = state.machines.filter(m => m.id !== id);
    save();
    renderMachines();
    refreshMachineSelects();
    refreshMaintMachineSelect();
  }

  /* ── Machine Rendering ──────────────────────────────────── */
  function renderMachines() {
    const grid = document.getElementById('machine-grid');
    if (state.machines.length === 0) {
      grid.innerHTML = `<div class="empty-state"><div class="empty-icon">&#128736;</div><p>No machines configured yet.<br>Add a machine to start creating quotes.</p></div>`;
      return;
    }
    grid.innerHTML = state.machines.map(m => {
      const amortHr    = PricingEngine.getAmortizationPerHour(m);
      const maintHr    = PricingEngine.getMaintenancePerHour(m);
      const totalHr    = amortHr + maintHr;
      const pct        = m.expectedLifespanHours > 0 ? Math.min(100, (m.hoursUsed||0) / m.expectedLifespanHours * 100) : 0;
      const maintTotal = PricingEngine.getActualMaintenanceCostTotal(m);
      const maintStr   = maintTotal != null ? `$${maintTotal.toFixed(2)} (logged)` : `$${(m.annualMaintenanceBudget||0)}/yr (budget)`;
      const badge      = `badge-${m.type.toLowerCase()}`;
      return `
        <div class="machine-card">
          <div class="machine-card-header">
            <div>
              <div class="machine-name">${esc(m.name)}</div>
              <span class="machine-badge ${badge}">${esc(m.type)}</span>
            </div>
          </div>
          <div class="machine-stats">
            <div class="stat-item"><div class="stat-label">Purchase</div><div class="stat-val">$${(m.purchasePrice||0).toLocaleString()}</div></div>
            <div class="stat-item"><div class="stat-label">Lifespan</div><div class="stat-val">${(m.expectedLifespanHours||0).toLocaleString()} hrs</div></div>
            <div class="stat-item"><div class="stat-label">Amort/hr</div><div class="stat-val text-orange">${PricingEngine.fmt(amortHr)}</div></div>
            <div class="stat-item"><div class="stat-label">Total $/hr</div><div class="stat-val text-orange">${PricingEngine.fmt(totalHr)}</div></div>
            <div class="stat-item"><div class="stat-label">Hours Used</div><div class="stat-val">${(m.hoursUsed||0).toFixed(0)} / ${(m.expectedLifespanHours||0).toLocaleString()}</div></div>
            <div class="stat-item"><div class="stat-label">Maintenance</div><div class="stat-val">${maintStr}</div></div>
          </div>
          <div style="margin-top:10px;background:#eef2f7;border-radius:20px;height:6px;overflow:hidden">
            <div style="background:var(--orange);height:100%;width:${pct}%;border-radius:20px;transition:width .4s"></div>
          </div>
          <div class="text-sm text-muted mt-8">${pct.toFixed(1)}% of lifespan used</div>
          <div class="machine-actions">
            <button class="btn btn-ghost btn-sm" onclick="App.openMachineModal('${m.id}')">&#9998; Edit</button>
            <button class="btn btn-danger btn-sm" onclick="App.deleteMachine('${m.id}')">&#128465; Delete</button>
          </div>
        </div>`;
    }).join('');
  }

  /* ── Machine Selects (maintenance only) ─────────────────── */
  function refreshMachineSelects() {
    const sel = document.getElementById('maint-machine-select');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">— Select a machine —</option>' +
      state.machines.map(m => `<option value="${m.id}"${m.id===cur?' selected':''}>${esc(m.name)} (${m.type})</option>`).join('');
  }

  /* ══════════════════ NEW QUOTE ENGINE ══════════════════════ */

  function gearPath(cx, cy, R, r, N, tf) {
    const pts = [], step = (2 * Math.PI) / N, ht = step * tf / 2;
    for (let i = 0; i < N; i++) {
      const tc = -Math.PI / 2 + i * step, a1 = tc - ht, a2 = tc + ht;
      const c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2);
      pts.push(`${(cx + r * c1).toFixed(2)},${(cy + r * s1).toFixed(2)}`);
      pts.push(`${(cx + R * c1).toFixed(2)},${(cy + R * s1).toFixed(2)}`);
      pts.push(`${(cx + R * c2).toFixed(2)},${(cy + R * s2).toFixed(2)}`);
      pts.push(`${(cx + r * c2).toFixed(2)},${(cy + r * s2).toFixed(2)}`);
    }
    return 'M' + pts.join('L') + 'Z';
  }

  function fitPowerLaw(pairs) {
    const v = pairs.filter(p => p.x > 0 && p.y > 0);
    if (!v.length) return null;
    if (v.length === 1) return () => v[0].y;
    const n = v.length, lx = v.map(p => Math.log(p.x)), ly = v.map(p => Math.log(p.y));
    const slx = lx.reduce((a,b) => a+b, 0), sly = ly.reduce((a,b) => a+b, 0);
    const slxx = lx.reduce((a,x) => a+x*x, 0), slxy = lx.reduce((a,x,i) => a+x*ly[i], 0);
    const denom = n*slxx - slx*slx;
    if (Math.abs(denom) < 1e-10) return () => Math.exp(sly / n);
    const b = (n*slxy - slx*sly) / denom, a = Math.exp((sly - b*slx) / n);
    return x => Math.max(a * Math.pow(x, b), 0);
  }

  function matOptions(selVal) {
    const mats = [
      ['FDM',   [['1.24','PLA'],['1.27','PETG'],['1.04','ABS'],['1.07','ASA'],['1.21','TPU'],['1.01','Nylon PA12 FDM'],['1.20','PC'],['1.30','CF-PLA']]],
      ['Resin', [['1.15','Standard Resin'],['1.15','ABS-Like Resin'],['1.10','Flexible Resin'],['1.18','High-Temp Resin']]],
      ['SLS',   [['1.01','Nylon PA12 SLS'],['1.03','Nylon PA11 SLS'],['1.22','Glass-Filled Nylon']]],
    ];
    return mats.map(([grp, items]) =>
      `<optgroup label="${grp}">${items.map(([v,l]) =>
        `<option value="${v}"${v===selVal?' selected':''}>${l} (${v} g/cm³)</option>`
      ).join('')}</optgroup>`
    ).join('');
  }

  function updateMatBadge(pid) {
    const density = parseFloat(document.getElementById(`p${pid}_matSel`)?.value) || 1.24;
    const kg = gv(`p${pid}_matKg`);
    const perG = kg / 1000;
    setText(`p${pid}_density`, density.toFixed(2) + ' g/cm³');
    setText(`p${pid}_perG`,    '$' + perG.toFixed(4));
    setText(`p${pid}_perCm3`,  '$' + (perG * density).toFixed(4));
  }

  function onMatChange(pid) { updateMatBadge(pid); calc(); }

  function partCardHTML(pid, vals) {
    const v = vals || {};
    const matSel = v.matSel || '1.24';
    return `
<div class="part-card" id="partCard_${pid}">
  <div class="part-card-hd" onclick="App.togglePartBody(${pid})">
    <div>
      <span class="part-num">Part ${quotePartIds.indexOf(pid) + 1}</span>
      <span class="part-title" id="partTitle_${pid}">${esc(v.jobName || 'Untitled Part')}</span>
    </div>
    <div class="part-btns" onclick="event.stopPropagation()">
      <button class="part-btn" onclick="App.clonePart(${pid})" title="Clone this part">&#10697; Clone</button>
      ${quotePartIds.length > 1 ? `<button class="part-btn danger" onclick="App.removePart(${pid})" title="Remove part">&#10005;</button>` : ''}
    </div>
  </div>
  <div class="part-body" id="partBody_${pid}">

    <div class="mat-bar">
      <div class="qfield" style="margin:0"><label>Material</label>
        <select id="p${pid}_matSel" onchange="App.onMatChange(${pid})">${matOptions(matSel)}</select>
      </div>
      <div class="qfield" style="margin:0"><label>Cost per kg</label>
        <div class="q-pre"><span>$</span><input type="number" id="p${pid}_matKg" value="${v.matKg||34}" step=".5" min="0" oninput="App.onMatChange(${pid})"></div>
      </div>
      <div><div class="mat-badge"><small>$/gram</small><span id="p${pid}_perG">—</span></div></div>
      <div><div class="mat-badge"><small>$/cm³</small><span id="p${pid}_perCm3">—</span></div></div>
      <div><div class="mat-badge"><small>Density</small><span id="p${pid}_density">—</span></div></div>
    </div>

    <div class="r4q" style="margin-bottom:10px">
      <div class="qfield"><label>Part Name</label>
        <input type="text" id="p${pid}_jobName" value="${esc(v.jobName||'')}" placeholder="Bracket v2"
          oninput="document.getElementById('partTitle_${pid}').textContent=this.value||'Untitled Part'">
      </div>
      <div class="qfield"><label>File / Revision</label><input type="text" id="p${pid}_fileName" value="${esc(v.fileName||'')}" placeholder="part.stl — Rev 1"></div>
      <div class="qfield"><label>Color / Finish</label><input type="text" id="p${pid}_color" value="${esc(v.color||'')}" placeholder="Black matte"></div>
      <div class="qfield"><label>Process / Printer</label><input type="text" id="p${pid}_printer" value="${esc(v.printer||'')}" placeholder="FDM — Bambu X1C"></div>
    </div>
    <div class="r4q" style="margin-bottom:10px">
      <div class="qfield"><label>Infill %</label><div class="q-suf"><span>%</span><input type="number" id="p${pid}_infill" value="${v.infill||20}" min="5" max="100" step="5" oninput="App.calc()"></div></div>
      <div class="qfield"><label>Layer Height (mm)</label><input type="number" id="p${pid}_layerH" value="${v.layerH||0.20}" step=".05" min=".05" oninput="App.calc()"></div>
      <div class="qfield"><label>Quantity</label><input type="number" id="p${pid}_qty" value="${v.qty||1}" min="1" step="1" style="font-size:1.1rem;font-weight:700;border:2px solid var(--accent2)" oninput="App.calc()"></div>
      <div class="qfield"><label>Special Instructions</label><input type="text" id="p${pid}_specInstr" value="${esc(v.specInstr||'')}" placeholder="Tree supports, custom temp…"></div>
    </div>

    <div style="font-size:.66rem;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Slicer Calibration</div>
    <div style="overflow-x:auto">
    <table class="cal-table">
      <thead><tr><th style="width:200px"></th><th>1 Part</th><th>5 Parts</th><th>10 Parts</th></tr></thead>
      <tbody>
        <tr><td class="cal-row-lbl">Total Print Time (hrs)</td>
          <td><input type="number" id="p${pid}_c1t" value="${v.c1t||''}" min="0" step=".25" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c5t" value="${v.c5t||''}" min="0" step=".25" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c10t" value="${v.c10t||''}" min="0" step=".25" placeholder="—" oninput="App.calc()"></td>
        </tr>
        <tr><td class="cal-row-lbl">Total Model Weight (g)</td>
          <td><input type="number" id="p${pid}_c1m" value="${v.c1m||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c5m" value="${v.c5m||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c10m" value="${v.c10m||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
        </tr>
        <tr><td class="cal-row-lbl">Total Support Weight (g)</td>
          <td><input type="number" id="p${pid}_c1s" value="${v.c1s||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c5s" value="${v.c5s||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
          <td><input type="number" id="p${pid}_c10s" value="${v.c10s||''}" min="0" step="1" placeholder="—" oninput="App.calc()"></td>
        </tr>
        <tr class="cal-div"><td colspan="4">Per-Part Averages (auto-calculated)</td></tr>
        <tr>
          <td class="cal-row-lbl">Time / Material / Machine / Production</td>
          <td class="cal-res" id="p${pid}_r1">—</td>
          <td class="cal-res" id="p${pid}_r5">—</td>
          <td class="cal-res" id="p${pid}_r10">—</td>
        </tr>
      </tbody>
    </table>
    </div>

    <div class="r4q" style="margin-top:10px">
      <div class="qfield"><label>Parts per Plate</label><input type="number" id="p${pid}_ppp" value="${v.ppp||5}" min="1" step="1" oninput="App.calc()"></div>
      <div class="qfield"><label>Plate Time (hrs)</label><input type="number" id="p${pid}_plateTime" value="${v.plateTime||0}" min="0" step=".25" placeholder="from slicer" oninput="App.calc()"></div>
      <div class="qfield"><label>Setup Time (hrs/run)</label><input type="number" id="p${pid}_setupHrs" value="${v.setupHrs||0.5}" min="0" step=".25" oninput="App.calc()"></div>
      <div class="qfield"><label>Post-Process (hrs/part)</label><input type="number" id="p${pid}_postHrs" value="${v.postHrs||0.1}" min="0" step=".05" oninput="App.calc()"></div>
    </div>
    <div class="r4q" style="margin-top:8px">
      <div class="qfield"><label>QC (hrs/part)</label><input type="number" id="p${pid}_qcHrs" value="${v.qcHrs||0.05}" min="0" step=".05" oninput="App.calc()"></div>
      <div class="qfield"><label>Printers Available</label><input type="number" id="p${pid}_numPrinters" value="${v.numPrinters||1}" min="1" step="1" oninput="App.calc()"></div>
      <div class="qfield"><label>Hrs/Day per Printer</label><input type="number" id="p${pid}_hrsPerDay" value="${v.hrsPerDay||20}" min="1" max="24" step="1" oninput="App.calc()"></div>
      <div></div>
    </div>

    <div class="sched-grid" id="p${pid}_sched">
      <div class="stat-box sb-blue"><div class="sv" id="p${pid}_plates">—</div><div class="sl">Build Plates</div></div>
      <div class="stat-box sb-purple"><div class="sv" id="p${pid}_hrs">—</div><div class="sl">Machine Hrs</div></div>
      <div class="stat-box sb-orange"><div class="sv" id="p${pid}_days">—</div><div class="sl">Prod Days</div></div>
      <div class="stat-box sb-green"><div class="sv" id="p${pid}_days24">—</div><div class="sl">Days 24/7</div></div>
    </div>

    <div class="part-mini" id="p${pid}_mini">
      <div class="part-mini-item">Prod cost/part: <span id="p${pid}_prodPerPart">—</span></div>
      <div class="part-mini-item">Cust price/part: <span id="p${pid}_custPerPart">—</span></div>
      <div class="part-mini-item">Part total (prod): <span id="p${pid}_partProdTotal">—</span></div>
      <div class="part-mini-item">Part total (cust): <span id="p${pid}_partCustTotal">—</span></div>
    </div>
  </div>
</div>`;
  }

  function calcPart(pid) {
    const machRate  = gv('r_machine'), laborRate = gv('r_labor');
    const failPct   = gv('r_fail') / 100;
    const rushPct   = gv('q_rushPct') / 100;
    const markupPct = gv('r_markup') / 100;
    const kg        = gv(`p${pid}_matKg`);
    const perG      = kg / 1000;
    const qty       = Math.max(1, gv(`p${pid}_qty`));
    const setupHrs  = gv(`p${pid}_setupHrs`), postHrs = gv(`p${pid}_postHrs`), qcHrs = gv(`p${pid}_qcHrs`);
    const partsPerPlate = Math.max(1, gv(`p${pid}_ppp`));
    const plateTime     = gv(`p${pid}_plateTime`);
    const numPrinters   = Math.max(1, gv(`p${pid}_numPrinters`));
    const hrsPerDay     = Math.max(1, gv(`p${pid}_hrsPerDay`));

    function parseCalData(t, m, s, n) {
      if (!t && !m) return null;
      return { time: (t || 0) / n, matG: ((m || 0) + (s || 0)) / n };
    }
    const cal1  = parseCalData(gv(`p${pid}_c1t`),  gv(`p${pid}_c1m`),  gv(`p${pid}_c1s`),  1);
    const cal5  = parseCalData(gv(`p${pid}_c5t`),  gv(`p${pid}_c5m`),  gv(`p${pid}_c5s`),  5);
    const cal10 = parseCalData(gv(`p${pid}_c10t`), gv(`p${pid}_c10m`), gv(`p${pid}_c10s`), 10);

    function showCalRow(pfx, cal) {
      if (!cal) { setText(pfx, '—'); return; }
      const mc = cal.matG * perG, mc2 = cal.time * machRate, fc = (mc + mc2) * failPct;
      setText(pfx, `${cal.time.toFixed(2)}h · ${fmtQ(mc)} mat · ${fmtQ(mc2)} mach · ${fmtQ(mc + mc2 + fc)} prod`);
    }
    showCalRow(`p${pid}_r1`,  cal1);
    showCalRow(`p${pid}_r5`,  cal5);
    showCalRow(`p${pid}_r10`, cal10);

    const tPairs = [], mPairs = [];
    if (cal1)  { tPairs.push({x:1,  y:cal1.time});  mPairs.push({x:1,  y:cal1.matG});  }
    if (cal5)  { tPairs.push({x:5,  y:cal5.time});  mPairs.push({x:5,  y:cal5.matG});  }
    if (cal10) { tPairs.push({x:10, y:cal10.time}); mPairs.push({x:10, y:cal10.matG}); }
    const timeFn = fitPowerLaw(tPairs), matFn = fitPowerLaw(mPairs);

    const plates       = Math.ceil(qty / partsPerPlate);
    const totalMachHrs = plates * plateTime;
    setText(`p${pid}_plates`,  plates);
    setText(`p${pid}_hrs`,     plateTime > 0 ? (totalMachHrs.toFixed(1) + ' h') : '—');
    setText(`p${pid}_days`,    plateTime > 0 ? ((totalMachHrs / (numPrinters * hrsPerDay)).toFixed(1) + ' d') : '—');
    setText(`p${pid}_days24`,  plateTime > 0 ? ((totalMachHrs / (numPrinters * 24)).toFixed(1) + ' d') : '—');

    if (!timeFn && !matFn) {
      ['prodPerPart','custPerPart','partProdTotal','partCustTotal'].forEach(k => setText(`p${pid}_${k}`, '—'));
      return { hasData: false, qty, pid };
    }

    function costAtN(n) {
      const t = timeFn ? timeFn(n) : 0, m = matFn ? matFn(n) : 0;
      const machC = t * machRate, matC = m * perG, failC = (machC + matC) * failPct;
      const rushC  = (machC + matC + failC) * rushPct;
      const setupC = setupHrs * laborRate / n;
      const postC  = postHrs * laborRate, qcC = qcHrs * laborRate;
      return { machC, matC, failC, rushC, setupC, postC, qcC,
               total: machC + matC + failC + rushC + setupC + postC + qcC };
    }

    const pp       = costAtN(qty);
    const prodTotal = pp.total * qty;
    const custTotal = prodTotal * (1 + markupPct);

    setText(`p${pid}_prodPerPart`,  fmtQ(pp.total));
    setText(`p${pid}_custPerPart`,  fmtQ(pp.total * (1 + markupPct)));
    setText(`p${pid}_partProdTotal`, fmtQ(prodTotal));
    setText(`p${pid}_partCustTotal`, fmtQ(custTotal));

    return { hasData: true, qty, pid, pp, prodTotal, custTotal, timeFn, matFn, markupPct };
  }

  function calcPart2(pid, N, fpResult) {
    if (!fpResult?.timeFn && !fpResult?.matFn) return null;
    const machRate = gv('r_machine'), laborRate = gv('r_labor');
    const failPct  = gv('r_fail') / 100, rushPct = gv('q_rushPct') / 100;
    const perG     = gv(`p${pid}_matKg`) / 1000;
    const setupHrs = gv(`p${pid}_setupHrs`), postHrs = gv(`p${pid}_postHrs`), qcHrs = gv(`p${pid}_qcHrs`);
    const t = fpResult.timeFn ? fpResult.timeFn(N) : 0;
    const m = fpResult.matFn  ? fpResult.matFn(N)  : 0;
    const machC = t * machRate, matC = m * perG, failC = (machC + matC) * failPct;
    const rushC  = (machC + matC + failC) * rushPct;
    const setupC = setupHrs * laborRate / N;
    const postC  = postHrs * laborRate, qcC = qcHrs * laborRate;
    return { machC, matC, failC, rushC, setupC, postC, qcC,
             total: machC + matC + failC + rushC + setupC + postC + qcC };
  }

  function calc() {
    quotePartIds.forEach(pid => updateMatBadge(pid));
    const markupPct = gv('r_markup') / 100, minCharge = gv('r_min');
    const shipping  = gv('q_shipping'), taxPct = gv('q_taxPct') / 100;
    const discPct   = gv('q_discPct') / 100, discFlat = gv('q_discFlat');

    const results  = quotePartIds.map(pid => calcPart(pid));
    const withData = results.filter(r => r.hasData);

    const totalProdCost = results.reduce((a, r) => a + (r.prodTotal || 0), 0);
    const totalQty      = results.reduce((a, r) => a + r.qty, 0);

    let bdLines = '';
    results.forEach((r, i) => {
      const pName = gs(`p${r.pid}_jobName`) || `Part ${i + 1}`;
      const pc    = r.hasData ? fmtQ(r.prodTotal) : 'no data';
      bdLines += `<div class="ln"><span class="lb">${esc(pName)} &times;${r.qty}</span><span class="vl">${pc}</span></div>`;
    });
    setText('partBreakdownLines', null);
    document.getElementById('partBreakdownLines').innerHTML = bdLines;

    const markupAmt  = totalProdCost * markupPct;
    const beforeDisc = totalProdCost + markupAmt + shipping;
    const discAmt    = beforeDisc * discPct + discFlat;
    const afterDisc  = Math.max(beforeDisc - discAmt, minCharge);
    const taxAmt     = afterDisc * taxPct;
    const custTotal  = afterDisc + taxAmt;
    const margin     = custTotal > shipping
      ? ((custTotal - shipping - taxAmt - totalProdCost) / (custTotal - shipping - taxAmt) * 100) : 0;

    setText('totalPartsQty', totalQty);
    setText('b_ship',   fmtQ(shipping));
    setText('b_total',  fmtQ(totalProdCost + shipping));
    setText('b_perpart', totalQty > 0 ? fmtQ((totalProdCost + shipping) / totalQty) : '—');
    setText('c_total',    fmtQ(custTotal));
    setText('c_qty',      totalQty);
    setText('c_partCount', quotePartIds.length);
    setText('c_markup',   fmtQ(markupAmt));
    setText('c_discount', '-' + fmtQ(discAmt));
    setText('c_tax',      fmtQ(taxAmt));
    setText('c_perpart',  totalQty > 0 ? fmtQ(custTotal / totalQty) : '—');
    setText('c_margin',   margin.toFixed(1) + '%');
    const mbar = document.getElementById('c_mbar');
    if (mbar) mbar.style.width = Math.min(Math.max(margin, 0), 100) + '%';

    const fp = withData[0];
    if (fp) {
      const pid = fp.pid;
      const calPts = [];
      const p1e  = calcPart2(pid, 1,  fp);
      const p5e  = calcPart2(pid, 5,  fp);
      const p10e = calcPart2(pid, 10, fp);
      if (p1e)  calPts.push({ x:1,  prod: p1e.total,  cust: p1e.total  * (1 + markupPct) });
      if (p5e)  calPts.push({ x:5,  prod: p5e.total,  cust: p5e.total  * (1 + markupPct) });
      if (p10e) calPts.push({ x:10, prod: p10e.total, cust: p10e.total * (1 + markupPct) });
      drawChart(
        n => calcPart2(pid, n, fp)?.total || 0,
        n => (calcPart2(pid, n, fp)?.total || 0) * (1 + markupPct),
        fp.qty, calPts
      );
    } else {
      const chartEl = document.getElementById('chart');
      if (chartEl) chartEl.innerHTML = '';
    }

    if (document.body.classList.contains('customer-mode')) updateCQ();
  }

  function drawChart(prodFn, custFn, targetQty, calPts) {
    const svg = document.getElementById('chart');
    if (!svg) return;
    svg.innerHTML = '';
    if (!prodFn) return;
    const W=700, H=155, PL=52, PR=16, PT=10, PB=28;
    const iW = W-PL-PR, iH = H-PT-PB;
    const maxQ = Math.max(targetQty * 1.4, 25);
    const prod = [], cust = [];
    for (let i = 0; i <= 80; i++) {
      const x = 1 + (maxQ - 1) * i / 80;
      prod.push({ x, y: prodFn(x) }); cust.push({ x, y: custFn(x) });
    }
    const allY = [...prod.map(p => p.y), ...cust.map(p => p.y)];
    const maxY = Math.max(...allY) * 1.1;
    const cx = x => PL + (x-1) / (maxQ-1) * iW;
    const cy = y => PT + (1 - y / maxY) * iH;
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i <= 4; i++) {
      const y = maxY * i / 4, py = cy(y);
      const ln = document.createElementNS(ns, 'line');
      ln.setAttribute('x1', PL); ln.setAttribute('x2', W-PR);
      ln.setAttribute('y1', py); ln.setAttribute('y2', py);
      ln.setAttribute('stroke', '#e5e7eb'); ln.setAttribute('stroke-width', '1'); svg.appendChild(ln);
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', PL-4); t.setAttribute('y', py+4);
      t.setAttribute('text-anchor', 'end'); t.setAttribute('font-size', '9'); t.setAttribute('fill', '#9ca3af');
      t.textContent = '$' + y.toFixed(2); svg.appendChild(t);
    }
    [1,5,10,20,50,100,200].filter(v => v <= maxQ * 1.05).forEach(v => {
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', cx(v)); t.setAttribute('y', H-PB+14);
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '9'); t.setAttribute('fill', '#9ca3af');
      t.textContent = v; svg.appendChild(t);
    });
    function poly(pts, color, dash) {
      const d = pts.map((p,i) => `${i===0?'M':'L'}${cx(p.x).toFixed(1)},${cy(p.y).toFixed(1)}`).join(' ');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '2'); if (dash) path.setAttribute('stroke-dasharray', dash);
      path.setAttribute('stroke-linecap', 'round'); svg.appendChild(path);
    }
    poly(prod, '#0f3460'); poly(cust, '#e94560', '5,3');
    const tx = cx(targetQty);
    const vl = document.createElementNS(ns, 'line');
    vl.setAttribute('x1', tx); vl.setAttribute('x2', tx);
    vl.setAttribute('y1', PT); vl.setAttribute('y2', H-PB);
    vl.setAttribute('stroke', '#6b7280'); vl.setAttribute('stroke-width', '1');
    vl.setAttribute('stroke-dasharray', '3,3'); svg.appendChild(vl);
    calPts.forEach(cp => {
      [{ y: cp.prod, c: '#0f3460' }, { y: cp.cust, c: '#e94560' }].forEach(dot => {
        const ci = document.createElementNS(ns, 'circle');
        ci.setAttribute('cx', cx(cp.x)); ci.setAttribute('cy', cy(dot.y));
        ci.setAttribute('r', '4'); ci.setAttribute('fill', dot.c); svg.appendChild(ci);
      });
    });
  }

  function syncCo() {
    const parts = [gs('coPhone'), gs('coEmail'), gs('coWebsite'), gs('coAddr')].filter(Boolean);
    const ctEl = document.getElementById('cq_contact');
    if (ctEl) ctEl.innerHTML = parts.join('<br>');
    const inEl = document.getElementById('cq_coInline');
    if (inEl) inEl.innerHTML = parts.join(' &middot; ');
  }

  function toggleView() {
    document.body.classList.toggle('customer-mode');
    const btn = document.getElementById('view-btn');
    if (document.body.classList.contains('customer-mode')) {
      if (btn) btn.textContent = '⚙ Internal View';
      updateCQ();
    } else {
      if (btn) btn.innerHTML = '&#128196; Customer Quote';
    }
  }

  function updateCQ() {
    setText('cq_qnum',  gs('qnum'));
    setText('cq_po',    gs('poNum') || '—');
    setText('cq_valid', gs('validUntil') || '—');
    setText('cq_lead',  gs('leadTime') || '—');
    setText('cq_pay',   gs('payTerms'));
    setText('cq_deliv', gs('delivMethod'));
    setText('cq_terms', gs('terms'));

    const cqDate = document.getElementById('cq_date');
    if (cqDate) cqDate.textContent = new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});

    const cp = [gs('clientName'), gs('clientCo'), gs('clientEmail'), gs('clientPhone'), gs('clientAddr')].filter(Boolean);
    const clientEl = document.getElementById('cq_client');
    if (clientEl) clientEl.innerHTML = cp.join('<br>') || '—';

    const machRate  = gv('r_machine'), laborRate = gv('r_labor');
    const markupPct = gv('r_markup') / 100, failPct = gv('r_fail') / 100;
    const rushPct   = gv('q_rushPct') / 100, minCharge = gv('r_min');
    const shipping  = gv('q_shipping'), taxPct = gv('q_taxPct') / 100;
    const discPct   = gv('q_discPct') / 100, discFlat = gv('q_discFlat');

    let lineRows = '', grandProd = 0, grandTotalQty = 0;
    quotePartIds.forEach((pid, i) => {
      const qty    = Math.max(1, gv(`p${pid}_qty`));
      const perG   = gv(`p${pid}_matKg`) / 1000;
      const setupHrs = gv(`p${pid}_setupHrs`), postHrs = gv(`p${pid}_postHrs`), qcHrs = gv(`p${pid}_qcHrs`);
      const tPairs = [], mPairs = [];
      function pcd(t, m, s, n) { return (!t && !m) ? null : { time: (t||0)/n, matG: ((m||0)+(s||0))/n }; }
      const p1  = pcd(gv(`p${pid}_c1t`),  gv(`p${pid}_c1m`),  gv(`p${pid}_c1s`),  1);
      const p5  = pcd(gv(`p${pid}_c5t`),  gv(`p${pid}_c5m`),  gv(`p${pid}_c5s`),  5);
      const p10 = pcd(gv(`p${pid}_c10t`), gv(`p${pid}_c10m`), gv(`p${pid}_c10s`), 10);
      if (p1)  { tPairs.push({x:1, y:p1.time});   mPairs.push({x:1, y:p1.matG});   }
      if (p5)  { tPairs.push({x:5, y:p5.time});   mPairs.push({x:5, y:p5.matG});   }
      if (p10) { tPairs.push({x:10,y:p10.time});  mPairs.push({x:10,y:p10.matG});  }
      const tFn = fitPowerLaw(tPairs), mFn = fitPowerLaw(mPairs);
      if (!tFn && !mFn) {
        lineRows += `<tr><td>${esc(gs(`p${pid}_jobName`) || `Part ${i+1}`)}</td><td>—</td><td>${qty}</td><td>—</td><td>—</td></tr>`;
        return;
      }
      const t2 = tFn ? tFn(qty) : 0, m2 = mFn ? mFn(qty) : 0;
      const machC = t2 * machRate, matC = m2 * perG, failC = (machC + matC) * failPct;
      const rushC  = (machC + matC + failC) * rushPct;
      const setupC = setupHrs * laborRate / qty;
      const postC  = postHrs * laborRate, qcC = qcHrs * laborRate;
      const prodPerPart = machC + matC + failC + rushC + setupC + postC + qcC;
      const custPerPart = prodPerPart * (1 + markupPct);
      const partTotal   = custPerPart * qty;
      grandProd += prodPerPart * qty; grandTotalQty += qty;
      const matEl   = document.getElementById(`p${pid}_matSel`);
      const matLabel = matEl ? (matEl.options[matEl.selectedIndex]?.text?.split(' (')[0] || '—') : '—';
      const specs    = [gs(`p${pid}_color`), `${gv(`p${pid}_infill`)}% infill`, `${gv(`p${pid}_layerH`).toFixed(2)}mm layer`].filter(Boolean).join(' · ');
      const printerTxt = gs(`p${pid}_printer`);
      lineRows += `<tr>
        <td><strong>${esc(gs(`p${pid}_jobName`) || `Part ${i+1}`)}</strong>${specs ? `<br><span style="font-size:.76rem;color:var(--muted)">${esc(specs)}</span>` : ''}</td>
        <td>${esc(matLabel)}${printerTxt ? `<br><span style="font-size:.76rem;color:var(--muted)">${esc(printerTxt)}</span>` : ''}</td>
        <td>${qty}</td><td>${fmtQ(custPerPart)}</td><td>${fmtQ(partTotal)}</td>
      </tr>`;
    });
    const linesEl = document.getElementById('cq_lines');
    if (linesEl) linesEl.innerHTML = lineRows || `<tr><td colspan="5" style="text-align:center;color:var(--muted)">Enter calibration data for each part</td></tr>`;

    const markupAmt  = grandProd * markupPct;
    const beforeDisc = grandProd + markupAmt + shipping;
    const discAmt    = beforeDisc * discPct + discFlat;
    const afterDisc  = Math.max(beforeDisc - discAmt, minCharge);
    const taxAmt     = afterDisc * taxPct;
    const custTotal  = afterDisc + taxAmt;
    const sub        = custTotal - taxAmt - shipping;
    setText('cq_subtotal', fmtQ(sub));
    setText('cq_ship',     fmtQ(shipping));
    setText('cq_tax',      fmtQ(taxAmt));
    setText('cq_disc',     discAmt > 0 ? '-' + fmtQ(discAmt) : '$0.00');
    setText('cq_grand',    fmtQ(custTotal));
    setText('cq_perpart2', grandTotalQty > 0 ? fmtQ(custTotal / grandTotalQty) + '/part avg' : '');
  }

  function addPart(cloneFromId) {
    const pid = quoteNextPartId++;
    quotePartIds.push(pid);
    let vals = {};
    if (cloneFromId != null) {
      const src = cloneFromId;
      vals = {
        matSel:      document.getElementById(`p${src}_matSel`)?.value || '1.24',
        matKg:       gv(`p${src}_matKg`) || 34,
        color:       gs(`p${src}_color`),
        printer:     gs(`p${src}_printer`),
        infill:      gv(`p${src}_infill`) || 20,
        layerH:      gv(`p${src}_layerH`) || 0.2,
        ppp:         gv(`p${src}_ppp`) || 5,
        plateTime:   gv(`p${src}_plateTime`) || 0,
        setupHrs:    gv(`p${src}_setupHrs`) || 0.5,
        postHrs:     gv(`p${src}_postHrs`) || 0.1,
        qcHrs:       gv(`p${src}_qcHrs`) || 0.05,
        numPrinters: gv(`p${src}_numPrinters`) || 1,
        hrsPerDay:   gv(`p${src}_hrsPerDay`) || 20,
        c1t: gv(`p${src}_c1t`)||'', c5t: gv(`p${src}_c5t`)||'', c10t: gv(`p${src}_c10t`)||'',
        c1m: gv(`p${src}_c1m`)||'', c5m: gv(`p${src}_c5m`)||'', c10m: gv(`p${src}_c10m`)||'',
        c1s: gv(`p${src}_c1s`)||'', c5s: gv(`p${src}_c5s`)||'', c10s: gv(`p${src}_c10s`)||'',
        qty: gv(`p${src}_qty`) || 1,
      };
    }
    const html = partCardHTML(pid, vals);
    document.getElementById('partsContainer').insertAdjacentHTML('beforeend', html);
    document.querySelectorAll(`#partCard_${pid} input, #partCard_${pid} select`).forEach(el => {
      el.addEventListener('input',  calc);
      el.addEventListener('change', calc);
    });
    updateMatBadge(pid);
    refreshPartNumbers();
    calc();
  }

  function clonePart(pid) { addPart(pid); }

  function removePart(pid) {
    if (quotePartIds.length <= 1) return;
    const idx = quotePartIds.indexOf(pid);
    if (idx > -1) quotePartIds.splice(idx, 1);
    const card = document.getElementById(`partCard_${pid}`);
    if (card) card.remove();
    refreshPartNumbers();
    calc();
  }

  function togglePartBody(pid) {
    const body = document.getElementById(`partBody_${pid}`);
    if (body) body.style.display = body.style.display === 'none' ? 'block' : '';
  }

  function refreshPartNumbers() {
    quotePartIds.forEach((pid, i) => {
      const numEl = document.querySelector(`#partCard_${pid} .part-num`);
      if (numEl) numEl.textContent = `Part ${i + 1}`;
      const rmBtn = document.querySelector(`#partCard_${pid} .part-btn.danger`);
      if (quotePartIds.length <= 1) {
        if (rmBtn) rmBtn.style.display = 'none';
      } else {
        if (!rmBtn) {
          const btns = document.querySelector(`#partCard_${pid} .part-btns`);
          if (btns) btns.insertAdjacentHTML('beforeend',
            `<button class="part-btn danger" onclick="App.removePart(${pid})" title="Remove part">&#10005;</button>`);
        } else {
          rmBtn.style.display = '';
        }
      }
    });
  }

  function saveQuote() {
    const clientName = gs('clientName');
    const jobName    = clientName || gs('clientCo') || ('Quote ' + gs('qnum'));

    const markupPct = gv('r_markup') / 100, minCharge = gv('r_min');
    const shipping  = gv('q_shipping'), taxPct = gv('q_taxPct') / 100;
    const discPct   = gv('q_discPct') / 100, discFlat = gv('q_discFlat');

    const results       = quotePartIds.map(pid => calcPart(pid));
    const totalProdCost = results.reduce((a, r) => a + (r.prodTotal || 0), 0);
    const totalQty      = results.reduce((a, r) => a + r.qty, 0);

    const markupAmt  = totalProdCost * markupPct;
    const beforeDisc = totalProdCost + markupAmt + shipping;
    const discAmt    = beforeDisc * discPct + discFlat;
    const afterDisc  = Math.max(beforeDisc - discAmt, minCharge);
    const taxAmt     = afterDisc * taxPct;
    const grandTotal = afterDisc + taxAmt;

    const quote = {
      id:          uid(),
      quoteNum:    gs('qnum'),
      jobName,
      clientName:  gs('clientName'),
      clientCo:    gs('clientCo'),
      clientEmail: gs('clientEmail'),
      date:        new Date().toISOString().slice(0, 10),
      grandTotal,
      prodTotal:   totalProdCost,
      totalQty,
      partCount:   quotePartIds.length,
      type:        'multipart',
    };

    state.quotes.unshift(quote);
    save();
    alert(`Quote #${quote.quoteNum} saved!`);
    switchTab('history');
  }

  function resetQuote() {
    if (!confirm('Start a new quote? All parts will be cleared.')) return;
    const n = parseInt(gs('qnum') || '1') + 1;
    const qnumEl = document.getElementById('qnum');
    if (qnumEl) qnumEl.value = String(n).padStart(3, '0');
    const qnumDisplay = document.getElementById('qnumDisplay');
    if (qnumDisplay && qnumEl) qnumDisplay.textContent = qnumEl.value;
    ['clientName','clientCo','clientEmail','clientPhone','clientAddr','leadTime','poNum'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('partsContainer').innerHTML = '';
    quotePartIds.length = 0;
    quoteNextPartId = 1;
    addPart();
  }

  function copyQuoteText() {
    const lines = [
      'ARIC LYNN LLC — 3D PRINT QUOTE',
      '='.repeat(40),
      `Quote #: ${gs('qnum')}  |  Date: ${document.getElementById('hdrDate')?.textContent || ''}`,
      `Client: ${[gs('clientName'), gs('clientCo')].filter(Boolean).join(', ') || '—'}`,
      `Email: ${gs('clientEmail')}  |  Phone: ${gs('clientPhone')}`,
      '',
      `--- PARTS (${quotePartIds.length}) ---`,
    ];
    quotePartIds.forEach((pid, i) => {
      const matEl    = document.getElementById(`p${pid}_matSel`);
      const matLabel = matEl ? (matEl.options[matEl.selectedIndex]?.text?.split(' (')[0] || '—') : '—';
      lines.push(`Part ${i+1}: ${gs(`p${pid}_jobName`) || '—'}  \xd7${Math.round(gv(`p${pid}_qty`))}  |  ${matLabel}`);
    });
    const bTotal = document.getElementById('b_total');
    const cTotal = document.getElementById('c_total');
    lines.push(
      '',
      '--- TOTALS ---',
      `Total Production: ${bTotal ? bTotal.textContent : '—'}`,
      `Customer Total:   ${cTotal ? cTotal.textContent : '—'}`,
      `Lead Time: ${gs('leadTime') || '—'}  |  Payment: ${gs('payTerms')}`,
      '',
      gs('terms'),
    );
    navigator.clipboard.writeText(lines.join('\n')).then(() => alert('Copied!'));
  }

  /* ── Quote History ──────────────────────────────────────── */
  function renderHistory() {
    const el  = document.getElementById('quote-history-list');
    const btn = document.getElementById('clear-history-btn');

    if (state.quotes.length === 0) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">&#128203;</div><p>No quotes saved yet.<br>Create and save a quote to see it here.</p></div>`;
      btn.style.display = 'none';
      return;
    }

    btn.style.display = '';
    el.innerHTML = state.quotes.map(q => {
      const isNew  = q.type === 'multipart';
      const price  = q.grandTotal != null ? q.grandTotal : ((q.breakdown && q.breakdown.sellingPrice) || 0);
      const cost   = q.prodTotal  != null ? q.prodTotal  : ((q.breakdown && q.breakdown.totalCost)    || 0);
      const meta2  = isNew
        ? `${q.partCount || '?'} parts &bull; ${q.totalQty || '?'} units`
        : `${esc(q.machineName || '')} ${q.machineType ? '(' + esc(q.machineType) + ')' : ''}`;
      return `
      <div class="quote-history-item">
        <div class="quote-history-header" onclick="toggleHistoryItem('${q.id}')">
          <div>
            <div class="quote-history-title">${esc(q.jobName || q.quoteNum || '—')}</div>
            <div class="quote-history-meta">${q.date} &bull; ${meta2}</div>
          </div>
          <div style="text-align:right">
            <div class="quote-history-price">${PricingEngine.fmt(price)}</div>
            <div class="text-sm text-muted">${isNew ? 'Prod: ' : 'Cost: '}${PricingEngine.fmt(cost)}</div>
          </div>
        </div>
        <div id="hist-${q.id}" class="quote-history-body">
          ${isNew ? renderNewQuoteSummary(q) : renderBreakdownTable(q)}
          <div style="margin-top:12px" class="btn-group">
            <button class="btn btn-ghost btn-sm" onclick="App.deleteQuote('${q.id}')">&#128465; Delete</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function renderNewQuoteSummary(q) {
    return `
      <table class="data-table">
        <thead><tr><th>Field</th><th class="text-right">Value</th></tr></thead>
        <tbody>
          <tr><td>Quote #</td><td class="text-right">${esc(q.quoteNum || '—')}</td></tr>
          ${q.clientName ? `<tr><td>Client</td><td class="text-right">${esc(q.clientName)}${q.clientCo ? ', ' + esc(q.clientCo) : ''}</td></tr>` : ''}
          <tr><td>Parts</td><td class="text-right">${q.partCount || '?'} line items &bull; ${q.totalQty || '?'} total units</td></tr>
          <tr><td>Production Cost</td><td class="text-right">${PricingEngine.fmt(q.prodTotal || 0)}</td></tr>
        </tbody>
        <tfoot>
          <tr style="background:var(--dark);color:#fff">
            <td class="fw-700" style="color:#fff">Customer Total</td>
            <td class="text-right fw-700" style="color:var(--orange);font-size:16px">${PricingEngine.fmt(q.grandTotal || 0)}</td>
          </tr>
        </tfoot>
      </table>`;
  }

  function renderBreakdownTable(q) {
    const r  = q.breakdown;
    const qd = q.quoteData;
    if (!r || !qd) return '<p class="text-muted text-sm">No breakdown data.</p>';
    const pm = qd.primaryMaterial, sm = qd.supportMaterial;
    const rows = [
      ['Primary Material',        PricingEngine.fmt(r.primaryMaterialCost),  pm && pm.name ? `${pm.quantity}${pm.unit} × ${pm.name}` : ''],
      sm && sm.enabled ? ['Support Material', PricingEngine.fmt(r.supportMaterialCost), sm.name ? `${sm.quantity}${sm.unit} × ${sm.name}` : ''] : null,
      ['Amortization',            PricingEngine.fmt(r.amortizationCost),     `${qd.machineRunTime} hrs × ${PricingEngine.fmt(r.amortPerHour)}/hr`],
      ['Maintenance',             PricingEngine.fmt(r.maintenanceCost),      `${qd.machineRunTime} hrs × ${PricingEngine.fmt(r.maintPerHour)}/hr`],
      ['Energy',                  PricingEngine.fmt(r.energyCost),           ''],
      ['Setup Labor',             PricingEngine.fmt(r.setupLaborCost),       `${qd.setupTime} hrs`],
      ['Post-Process Labor',      PricingEngine.fmt(r.postProcLaborCost),    `${qd.postProcessingTime} hrs`],
      ['Shipping',                PricingEngine.fmt(r.shippingCost),         ''],
      r.miscCost > 0 ? ['Misc / Consumables', PricingEngine.fmt(r.miscCost), ''] : null,
      [`Overhead (${qd.overheadPercent}%)`, PricingEngine.fmt(r.overheadCost), ''],
    ].filter(Boolean);
    const rowsHtml = rows.map(([label, val, note]) =>
      `<tr><td>${label}</td><td class="text-muted text-sm">${note}</td><td class="text-right">${val}</td></tr>`
    ).join('');
    return `
      <table class="data-table">
        <thead><tr><th>Item</th><th>Detail</th><th class="text-right">Cost</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="border-top:2px solid var(--border)"><td class="fw-700">Total Cost</td><td></td><td class="text-right fw-700">${PricingEngine.fmt(r.totalCost)}</td></tr>
          <tr><td class="text-green fw-700">Profit (${qd.profitMarginPercent}%)</td><td></td><td class="text-right text-green fw-700">${PricingEngine.fmt(r.profit)}</td></tr>
          <tr style="background:var(--dark);color:#fff"><td class="fw-700" style="color:#fff">Selling Price</td><td></td><td class="text-right fw-700" style="color:var(--orange);font-size:16px">${PricingEngine.fmt(r.sellingPrice)}</td></tr>
        </tfoot>
      </table>`;
  }

  function toggleHistoryItem(id) {
    const body = document.getElementById('hist-' + id);
    if (body) body.classList.toggle('open');
  }

  function deleteQuote(id) {
    if (!confirm('Delete this quote?')) return;
    state.quotes = state.quotes.filter(q => q.id !== id);
    save();
    renderHistory();
  }

  function clearHistory() {
    if (!confirm('Delete ALL quote history? This cannot be undone.')) return;
    state.quotes = [];
    save();
    renderHistory();
  }

  /* ── Maintenance Log ────────────────────────────────────── */
  function refreshMaintMachineSelect() {
    const sel = document.getElementById('maint-machine-select');
    const cur = sel.value;
    sel.innerHTML = '<option value="">— Select a machine —</option>' +
      state.machines.map(m => `<option value="${m.id}"${m.id===cur?' selected':''}>${esc(m.name)} (${m.type})</option>`).join('');
    onMaintMachineSelect();
  }

  function onMaintMachineSelect() {
    const id = document.getElementById('maint-machine-select').value;
    const m  = state.machines.find(x => x.id === id);
    const statsEl   = document.getElementById('maint-stats');
    const formEl    = document.getElementById('maint-log-form');
    const tableCard = document.getElementById('maint-log-table-card');
    const hoursCard = document.getElementById('maint-hours-card');

    if (!m) {
      statsEl.classList.add('hidden');
      formEl.style.display    = 'none';
      tableCard.style.display = 'none';
      hoursCard.style.display = 'none';
      return;
    }
    hoursCard.style.display = 'block';
    document.getElementById('maint-hours-used').value = m.hoursUsed || '';
    document.getElementById('maint-hours-at').value   = m.hoursUsed || '';
    formEl.style.display    = 'block';
    tableCard.style.display = 'block';
    statsEl.classList.remove('hidden');
    document.getElementById('maint-date').value = new Date().toISOString().slice(0, 10);
    renderMaintStats(m);
    renderMaintTable(m);
  }

  function updateMachineHours() {
    const id  = document.getElementById('maint-machine-select').value;
    const hrs = parseFloat(document.getElementById('maint-hours-used').value) || 0;
    const m   = state.machines.find(x => x.id === id);
    if (!m) return;
    m.hoursUsed = hrs;
    save();
    renderMaintStats(m);
    renderMachines();
  }

  function renderMaintStats(m) {
    const log        = m.maintenanceLog || [];
    const total      = log.reduce((s, e) => s + (parseFloat(e.cost) || 0), 0);
    const hoursUsed  = m.hoursUsed || 0;
    const actualPerHr = hoursUsed > 0 && log.length > 0 ? total / hoursUsed : null;
    const budgetPerHr = (m.annualMaintenanceBudget || 0) / (m.annualOperatingHours || 2000);
    document.getElementById('maint-stats').innerHTML = `
      <div class="stat-card"><div class="stat-card-label">Log Entries</div><div class="stat-card-value">${log.length}</div><div class="stat-card-sub">maintenance events</div></div>
      <div class="stat-card"><div class="stat-card-label">Total Cost</div><div class="stat-card-value">${PricingEngine.fmt(total)}</div><div class="stat-card-sub">from log</div></div>
      <div class="stat-card"><div class="stat-card-label">Hours Used</div><div class="stat-card-value">${hoursUsed.toFixed(0)}</div><div class="stat-card-sub">of ${(m.expectedLifespanHours||0).toLocaleString()} hr lifespan</div></div>
      <div class="stat-card"><div class="stat-card-label">Actual $/hr</div><div class="stat-card-value">${actualPerHr != null ? PricingEngine.fmt(actualPerHr) : '—'}</div><div class="stat-card-sub">${actualPerHr != null ? 'used in quotes' : 'budget: '+PricingEngine.fmt(budgetPerHr)+'/hr'}</div></div>
      <div class="stat-card"><div class="stat-card-label">Amort. Rate</div><div class="stat-card-value">${PricingEngine.fmt(PricingEngine.getAmortizationPerHour(m))}</div><div class="stat-card-sub">per hour</div></div>
      <div class="stat-card"><div class="stat-card-label">Total $/hr</div><div class="stat-card-value text-orange">${PricingEngine.fmt(PricingEngine.getAmortizationPerHour(m) + PricingEngine.getMaintenancePerHour(m))}</div><div class="stat-card-sub">amort + maint</div></div>`;
  }

  function renderMaintTable(m) {
    const log   = m.maintenanceLog || [];
    const tbody = document.getElementById('maint-log-tbody');
    const total = document.getElementById('maint-total');
    if (log.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted" style="padding:20px">No maintenance entries yet.</td></tr>';
    } else {
      tbody.innerHTML = [...log].sort((a, b) => (b.date||'').localeCompare(a.date||'')).map(e => `
        <tr>
          <td>${e.date || '—'}</td>
          <td><span class="machine-badge ${maintCategoryBadge(e.category)}">${esc(e.category)}</span></td>
          <td>${esc(e.description)}</td>
          <td class="font-mono">${(parseFloat(e.hoursAtEvent)||0).toFixed(1)} hrs</td>
          <td class="text-right font-mono">${PricingEngine.fmt(e.cost)}</td>
          <td><button class="btn btn-danger btn-sm" onclick="App.deleteMaintenanceEntry('${m.id}','${e.id}')">&#128465;</button></td>
        </tr>`).join('');
    }
    total.textContent = PricingEngine.fmt(log.reduce((s, e) => s + (parseFloat(e.cost) || 0), 0));
  }

  function maintCategoryBadge(cat) {
    const map = { 'Scheduled':'badge-fdm','Unscheduled':'badge-metal','Consumable':'badge-sla','Upgrade':'badge-sls','Inspection':'badge-other' };
    return map[cat] || 'badge-other';
  }

  function addMaintenanceEntry() {
    const machineId = document.getElementById('maint-machine-select').value;
    const m = state.machines.find(x => x.id === machineId);
    if (!m) return;
    const desc = document.getElementById('maint-desc').value.trim();
    const cost = parseFloat(document.getElementById('maint-cost').value) || 0;
    const date = document.getElementById('maint-date').value;
    if (!desc) { alert('Please enter a description for the maintenance event.'); return; }
    if (!date) { alert('Please select a date.'); return; }
    const entry = {
      id: uid(), date,
      category:     document.getElementById('maint-category').value,
      description:  desc, cost,
      hoursAtEvent: parseFloat(document.getElementById('maint-hours-at').value) || 0,
    };
    if (!m.maintenanceLog) m.maintenanceLog = [];
    m.maintenanceLog.push(entry);
    save();
    document.getElementById('maint-desc').value = '';
    document.getElementById('maint-cost').value = '';
    renderMaintStats(m);
    renderMaintTable(m);
    renderMachines();
  }

  function deleteMaintenanceEntry(machineId, entryId) {
    if (!confirm('Delete this maintenance entry?')) return;
    const m = state.machines.find(x => x.id === machineId);
    if (!m) return;
    m.maintenanceLog = (m.maintenanceLog || []).filter(e => e.id !== entryId);
    save();
    renderMaintStats(m);
    renderMaintTable(m);
    renderMachines();
  }

  /* ── Delivery Sheets ────────────────────────────────────── */
  const DS_STATUS = ['Pending', 'In Production', 'Ready', 'Shipped', 'Delivered'];

  function openDeliverySheetModal() {
    const sel = document.getElementById('ds-quote-link');
    sel.innerHTML = '<option value="">— Standalone / no quote —</option>' +
      state.quotes.map(q => {
        const price = q.grandTotal != null ? q.grandTotal : ((q.breakdown && q.breakdown.sellingPrice) || 0);
        return `<option value="${q.id}">${esc(q.jobName || q.quoteNum || '—')} (${q.date}) — ${PricingEngine.fmt(price)}</option>`;
      }).join('');
    ['ds-job-name','ds-po-number','ds-customer-name','ds-company','ds-email',
     'ds-phone','ds-address','ds-notes','ds-total-qty','ds-total-value'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('ds-qty-unit').value   = 'pcs';
    document.getElementById('ds-quote-link').value = '';
    document.getElementById('delivery-sheet-modal').classList.add('open');
  }

  function closeDeliverySheetModal() {
    document.getElementById('delivery-sheet-modal').classList.remove('open');
  }

  function onDeliveryQuoteLink() {
    const quoteId = document.getElementById('ds-quote-link').value;
    const quote   = state.quotes.find(q => q.id === quoteId);
    if (!quote) return;
    document.getElementById('ds-job-name').value    = quote.jobName || quote.quoteNum || '';
    const price = quote.grandTotal != null ? quote.grandTotal : ((quote.breakdown && quote.breakdown.sellingPrice) || 0);
    document.getElementById('ds-total-value').value = price.toFixed(2);
  }

  function saveDeliverySheet() {
    const jobName = document.getElementById('ds-job-name').value.trim();
    if (!jobName) { alert('Please enter a job/project name.'); return; }
    const sheet = {
      id:              uid(),
      quoteId:         document.getElementById('ds-quote-link').value,
      jobName,
      poNumber:        document.getElementById('ds-po-number').value.trim(),
      customerName:    document.getElementById('ds-customer-name').value.trim(),
      customerCompany: document.getElementById('ds-company').value.trim(),
      customerEmail:   document.getElementById('ds-email').value.trim(),
      customerPhone:   document.getElementById('ds-phone').value.trim(),
      customerAddress: document.getElementById('ds-address').value.trim(),
      notes:           document.getElementById('ds-notes').value.trim(),
      totalQuantity:   parseFloat(document.getElementById('ds-total-qty').value)   || 0,
      quantityUnit:    document.getElementById('ds-qty-unit').value,
      totalValue:      parseFloat(document.getElementById('ds-total-value').value) || 0,
      createdDate:     new Date().toISOString().slice(0, 10),
      deliveries:      [],
    };
    state.deliverySheets.unshift(sheet);
    save();
    closeDeliverySheetModal();
    renderDeliveryList();
  }

  function renderDeliveryList() {
    const el = document.getElementById('delivery-sheets-list');
    if (!el) return;
    if (state.deliverySheets.length === 0) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">&#128666;</div><p>No delivery sheets yet.<br>Create a sheet from a saved quote or enter details manually.</p></div>`;
      return;
    }
    el.innerHTML = state.deliverySheets.map(sheet => {
      const t     = calcDeliveryTotals(sheet);
      const total = sheet.totalQuantity || 0;
      const pct   = total > 0 ? Math.min(100, (t.deliveredQty + t.shippedQty) / total * 100) : 0;
      const recvd = sheet.deliveries.filter(d => d.status === 'Delivered').reduce((s,d) => s + (parseFloat(d.partialPayment)||0), 0);
      const customer = [sheet.customerName, sheet.customerCompany].filter(Boolean).join(' · ');
      return `
      <div class="quote-history-item">
        <div class="quote-history-header" onclick="App.toggleDeliverySheet('${sheet.id}')">
          <div style="flex:1">
            <div class="quote-history-title">
              ${esc(sheet.jobName)}
              ${sheet.poNumber ? `<span class="text-muted text-sm fw-700 ml-8" style="margin-left:8px">${esc(sheet.poNumber)}</span>` : ''}
            </div>
            <div class="quote-history-meta">
              ${customer ? esc(customer) + ' &bull; ' : ''}Created ${sheet.createdDate} &bull; ${sheet.deliveries.length} deliveries
            </div>
            <div class="delivery-progress">
              <div class="delivery-progress-track">
                <div class="delivery-progress-fill" style="width:${pct.toFixed(0)}%"></div>
              </div>
              <span>${t.deliveredQty} / ${total} ${sheet.quantityUnit||'pcs'} delivered (${pct.toFixed(0)}%)</span>
              &nbsp;<span class="text-orange">&#9679; ${t.shippedQty} shipped</span>
              &nbsp;<span class="text-muted">&#9679; ${t.pendingQty} pending</span>
            </div>
          </div>
          <div style="text-align:right;margin-left:16px;flex-shrink:0">
            <div class="quote-history-price">${PricingEngine.fmt(sheet.totalValue)}</div>
            <div class="text-sm text-muted">Received: ${PricingEngine.fmt(recvd)}</div>
          </div>
        </div>
        <div id="ds-body-${sheet.id}" class="quote-history-body">
          ${renderDeliverySheetDetail(sheet)}
        </div>
      </div>`;
    }).join('');
  }

  function renderDeliverySheetDetail(sheet) {
    const customerHtml = (sheet.customerName || sheet.customerCompany || sheet.customerAddress || sheet.customerEmail) ? `
      <div class="card" style="margin-bottom:14px">
        <div class="card-title"><span class="icon">&#128100;</span> Customer</div>
        <div class="three-col" style="font-size:13px;gap:12px">
          ${sheet.customerName    ? `<div><div class="stat-label">Name</div><div>${esc(sheet.customerName)}</div></div>` : ''}
          ${sheet.customerCompany ? `<div><div class="stat-label">Company</div><div>${esc(sheet.customerCompany)}</div></div>` : ''}
          ${sheet.customerEmail   ? `<div><div class="stat-label">Email</div><div>${esc(sheet.customerEmail)}</div></div>` : ''}
          ${sheet.customerPhone   ? `<div><div class="stat-label">Phone</div><div>${esc(sheet.customerPhone)}</div></div>` : ''}
          ${sheet.customerAddress ? `<div style="grid-column:1/-1"><div class="stat-label">Address</div><div>${esc(sheet.customerAddress).replace(/\n/g,'<br>')}</div></div>` : ''}
        </div>
      </div>` : '';

    const entries  = [...(sheet.deliveries||[])].sort((a,b) => (a.scheduledDate||'').localeCompare(b.scheduledDate||''));
    const tableRows = entries.map((d,i) => `
      <tr>
        <td class="text-center text-muted fw-700" style="width:32px">${i+1}</td>
        <td>${d.scheduledDate||'—'}</td>
        <td>${esc(d.description)}</td>
        <td class="text-right font-mono">${d.quantity||0}&nbsp;${sheet.quantityUnit}</td>
        <td class="text-right font-mono">${d.percentOfOrder!=null?d.percentOfOrder+'%':'—'}</td>
        <td class="text-right font-mono">${d.partialPayment?PricingEngine.fmt(d.partialPayment):'—'}</td>
        <td>
          <select class="delivery-status-sel" onchange="App.updateDeliveryEntryStatus('${sheet.id}','${d.id}',this.value)">
            ${DS_STATUS.map(s=>`<option value="${s}"${s===d.status?' selected':''}>${s}</option>`).join('')}
          </select>
        </td>
        <td class="text-muted text-sm">${d.actualDate||'—'}</td>
        <td class="text-muted text-sm font-mono">${esc(d.trackingNumber||'')}</td>
        <td><button class="btn btn-danger btn-sm" onclick="App.deleteDeliveryEntry('${sheet.id}','${d.id}')">&#128465;</button></td>
      </tr>`).join('');

    const t = calcDeliveryTotals(sheet);
    const table = `
      <div style="overflow-x:auto;margin-bottom:16px">
        <table class="data-table delivery-table">
          <thead><tr>
            <th class="text-center">#</th><th>Sched. Date</th><th>Description</th>
            <th class="text-right">Qty</th><th class="text-right">%</th>
            <th class="text-right">Payment</th><th>Status</th>
            <th>Actual Date</th><th>Tracking #</th><th></th>
          </tr></thead>
          <tbody>${tableRows||'<tr><td colspan="10" class="text-center text-muted" style="padding:20px">No deliveries scheduled yet.</td></tr>'}</tbody>
          <tfoot>
            <tr style="background:#f0f4f8;font-weight:700">
              <td colspan="3">Totals</td>
              <td class="text-right font-mono">${t.qty}&nbsp;${sheet.quantityUnit}</td>
              <td class="text-right font-mono">${t.pct>0?t.pct+'%':''}</td>
              <td class="text-right font-mono">${t.payment>0?PricingEngine.fmt(t.payment):''}</td>
              <td colspan="4" class="text-sm">
                <span class="text-green">&#9679; ${t.deliveredQty} delivered</span> &nbsp;
                <span class="text-orange">&#9679; ${t.shippedQty} shipped</span> &nbsp;
                <span class="text-muted">&#9679; ${t.pendingQty} pending</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>`;

    const addForm = `
      <div class="card" style="background:#fafbfd;margin-bottom:14px;padding:14px">
        <div class="card-title" style="margin-bottom:12px"><span class="icon">&#43;</span> Add Delivery to Schedule</div>
        <div class="form-row">
          <div class="form-group"><label>Scheduled Date</label><input type="date" id="de-date-${sheet.id}" value="${new Date().toISOString().slice(0,10)}"></div>
          <div class="form-group"><label>Description</label><input type="text" id="de-desc-${sheet.id}" placeholder="e.g. Phase 1 – first batch"></div>
        </div>
        <div class="form-row-3">
          <div class="form-group"><label>Quantity (${sheet.quantityUnit})</label><input type="number" id="de-qty-${sheet.id}" min="0" step="1" placeholder="0" oninput="App.autoCalcDelivery('${sheet.id}')"></div>
          <div class="form-group"><label>% of Order</label><input type="number" id="de-pct-${sheet.id}" min="0" max="100" step="0.1" placeholder="auto"></div>
          <div class="form-group"><label>Partial Payment ($)</label><input type="number" id="de-pay-${sheet.id}" min="0" step="0.01" placeholder="auto"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Initial Status</label>
            <select id="de-status-${sheet.id}">${DS_STATUS.map(s=>`<option value="${s}"${s==='Pending'?' selected':''}>${s}</option>`).join('')}</select>
          </div>
          <div class="form-group"><label>Tracking Number</label><input type="text" id="de-tracking-${sheet.id}" placeholder="Optional"></div>
        </div>
        <div class="form-group"><label>Notes</label><input type="text" id="de-notes-${sheet.id}" placeholder="Special requirements…"></div>
        <button class="btn btn-orange btn-sm" onclick="App.addDeliveryEntry('${sheet.id}')">&#43; Add to Schedule</button>
      </div>`;

    const notesHtml = sheet.notes ? `<div class="alert alert-info" style="font-size:12px">&#128172; ${esc(sheet.notes)}</div>` : '';
    return `
      ${customerHtml}
      <div class="card" style="margin-bottom:14px">
        <div class="card-title">
          <span class="icon">&#128666;</span> Delivery Schedule
          <span style="margin-left:auto;font-weight:400;font-size:12px;text-transform:none;letter-spacing:0;color:var(--text)">
            Total: <b>${sheet.totalQuantity}&nbsp;${sheet.quantityUnit}</b>
            &nbsp;|&nbsp; Order Value: <b>${PricingEngine.fmt(sheet.totalValue)}</b>
            ${sheet.poNumber?` &nbsp;|&nbsp; PO: <b>${esc(sheet.poNumber)}</b>`:''}
          </span>
        </div>
        ${table}${addForm}
      </div>
      ${notesHtml}
      <div class="btn-group" style="margin-top:4px">
        <button class="btn btn-primary btn-sm" onclick="App.printDeliverySheet('${sheet.id}')">&#128424; Print Sheet</button>
        <button class="btn btn-danger btn-sm"  onclick="App.deleteDeliverySheet('${sheet.id}')">&#128465; Delete Sheet</button>
      </div>`;
  }

  function calcDeliveryTotals(sheet) {
    const d = sheet.deliveries || [];
    return {
      qty:          d.reduce((s,e) => s + (parseFloat(e.quantity)||0), 0),
      pct:          Math.round(d.reduce((s,e) => s + (parseFloat(e.percentOfOrder)||0), 0)),
      payment:      d.reduce((s,e) => s + (parseFloat(e.partialPayment)||0), 0),
      deliveredQty: d.filter(e => e.status==='Delivered').reduce((s,e) => s+(parseFloat(e.quantity)||0), 0),
      shippedQty:   d.filter(e => e.status==='Shipped').reduce((s,e)  => s+(parseFloat(e.quantity)||0), 0),
      pendingQty:   d.filter(e => !['Delivered','Shipped'].includes(e.status)).reduce((s,e) => s+(parseFloat(e.quantity)||0), 0),
    };
  }

  function toggleDeliverySheet(id) {
    const body = document.getElementById('ds-body-' + id);
    if (body) body.classList.toggle('open');
  }

  function autoCalcDelivery(sheetId) {
    const sheet = state.deliverySheets.find(s => s.id === sheetId);
    if (!sheet) return;
    const qty   = parseFloat(document.getElementById(`de-qty-${sheetId}`).value) || 0;
    const pctEl = document.getElementById(`de-pct-${sheetId}`);
    const payEl = document.getElementById(`de-pay-${sheetId}`);
    if (sheet.totalQuantity > 0 && qty > 0 && !pctEl.value) {
      pctEl.value = ((qty / sheet.totalQuantity) * 100).toFixed(1);
    }
    if (sheet.totalValue > 0 && qty > 0 && sheet.totalQuantity > 0 && !payEl.value) {
      payEl.value = ((qty / sheet.totalQuantity) * sheet.totalValue).toFixed(2);
    }
  }

  function addDeliveryEntry(sheetId) {
    const sheet = state.deliverySheets.find(s => s.id === sheetId);
    if (!sheet) return;
    const desc = document.getElementById(`de-desc-${sheetId}`).value.trim();
    const date = document.getElementById(`de-date-${sheetId}`).value;
    if (!desc) { alert('Please enter a description for this delivery.'); return; }
    if (!date) { alert('Please select a scheduled date.'); return; }
    const entry = {
      id:             uid(),
      scheduledDate:  date,
      description:    desc,
      quantity:       parseFloat(document.getElementById(`de-qty-${sheetId}`).value)     || 0,
      percentOfOrder: parseFloat(document.getElementById(`de-pct-${sheetId}`).value)     || null,
      partialPayment: parseFloat(document.getElementById(`de-pay-${sheetId}`).value)     || 0,
      status:         document.getElementById(`de-status-${sheetId}`).value,
      actualDate:     '',
      trackingNumber: document.getElementById(`de-tracking-${sheetId}`).value.trim(),
      notes:          document.getElementById(`de-notes-${sheetId}`).value.trim(),
    };
    if (!sheet.deliveries) sheet.deliveries = [];
    sheet.deliveries.push(entry);
    save();
    renderDeliveryList();
    requestAnimationFrame(() => {
      const body = document.getElementById(`ds-body-${sheetId}`);
      if (body) body.classList.add('open');
    });
  }

  function updateDeliveryEntryStatus(sheetId, entryId, newStatus) {
    const sheet = state.deliverySheets.find(s => s.id === sheetId);
    if (!sheet) return;
    const entry = (sheet.deliveries||[]).find(e => e.id === entryId);
    if (!entry) return;
    entry.status = newStatus;
    if (newStatus === 'Delivered' && !entry.actualDate) {
      entry.actualDate = new Date().toISOString().slice(0, 10);
    }
    save();
    renderDeliveryList();
    requestAnimationFrame(() => {
      const body = document.getElementById(`ds-body-${sheetId}`);
      if (body) body.classList.add('open');
    });
  }

  function deleteDeliveryEntry(sheetId, entryId) {
    if (!confirm('Remove this delivery from the schedule?')) return;
    const sheet = state.deliverySheets.find(s => s.id === sheetId);
    if (!sheet) return;
    sheet.deliveries = (sheet.deliveries||[]).filter(e => e.id !== entryId);
    save();
    renderDeliveryList();
    requestAnimationFrame(() => {
      const body = document.getElementById(`ds-body-${sheetId}`);
      if (body) body.classList.add('open');
    });
  }

  function deleteDeliverySheet(id) {
    if (!confirm('Delete this delivery sheet? This cannot be undone.')) return;
    state.deliverySheets = state.deliverySheets.filter(s => s.id !== id);
    save();
    renderDeliveryList();
  }

  function printDeliverySheet(sheetId) {
    const sheet = state.deliverySheets.find(s => s.id === sheetId);
    if (!sheet) return;
    const win = window.open('', '_blank');
    win.document.write(buildDeliveryPrintHTML(sheet));
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 400);
  }

  function buildDeliveryPrintHTML(sheet) {
    const entries = [...(sheet.deliveries||[])].sort((a,b) => (a.scheduledDate||'').localeCompare(b.scheduledDate||''));
    const t = calcDeliveryTotals(sheet);
    const statusStyle = s => {
      if (s==='Delivered')     return 'color:#27a060;font-weight:700';
      if (s==='Shipped')       return 'color:#e8702a;font-weight:700';
      if (s==='Ready')         return 'color:#d97706;font-weight:700';
      if (s==='In Production') return 'color:#2563eb;font-weight:600';
      return 'color:#6b7f93';
    };
    const rows = entries.map((d,i) => `
      <tr>
        <td>${i+1}</td>
        <td>${d.scheduledDate||'—'}</td>
        <td>${esc(d.description)}</td>
        <td style="text-align:right">${d.quantity||0} ${sheet.quantityUnit}</td>
        <td style="text-align:right">${d.percentOfOrder!=null?d.percentOfOrder+'%':'—'}</td>
        <td style="text-align:right">${d.partialPayment?'$'+parseFloat(d.partialPayment).toFixed(2):'—'}</td>
        <td style="${statusStyle(d.status)}">${d.status}</td>
        <td>${d.actualDate||'—'}</td>
        <td>${esc(d.trackingNumber||'')}</td>
        <td style="color:#6b7f93;font-size:10px">${esc(d.notes||'')}</td>
      </tr>`).join('');
    const pctDone  = sheet.totalQuantity > 0 ? ((t.deliveredQty / sheet.totalQuantity) * 100).toFixed(0) : 0;
    const remaining = sheet.totalQuantity - t.deliveredQty - t.shippedQty;
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Delivery Sheet – ${esc(sheet.jobName)}</title>
<style>*{box-sizing:border-box;margin:0;padding:0;}body{font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#1e2d3d;padding:28px;}
.doc-header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:14px;border-bottom:3px solid #1a2b3c;margin-bottom:18px;}
.brand{font-size:20px;font-weight:800;color:#1a2b3c;}.brand span{color:#e8702a;}
.doc-title{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#e8702a;margin-top:3px;}
.doc-meta{text-align:right;color:#6b7f93;font-size:10px;line-height:1.7;}.doc-meta strong{color:#1e2d3d;font-size:12px;display:block;}
.info-section{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:18px;}
.info-block{padding:10px 14px;background:#f8fafc;border-radius:5px;border:1px solid #e5eaf0;}
.info-block h4{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#6b7f93;font-weight:700;margin-bottom:6px;}
.info-block p{font-size:11px;line-height:1.6;}
table{width:100%;border-collapse:collapse;margin-bottom:14px;}
th{background:#1a2b3c;color:#fff;padding:7px 9px;text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:.5px;}
td{padding:7px 9px;border-bottom:1px solid #e5eaf0;font-size:10px;vertical-align:middle;}
tr:nth-child(even) td{background:#f8fafc;}.tfoot-row td{background:#f0f4f8!important;font-weight:700;border-top:2px solid #1a2b3c;}
.summary-bar{display:flex;gap:14px;background:#1a2b3c;color:#fff;border-radius:6px;padding:12px 16px;margin-bottom:14px;}
.summary-item{flex:1;}.summary-item label{font-size:8px;text-transform:uppercase;letter-spacing:.5px;color:#8ca8c2;display:block;}
.summary-item span{font-size:15px;font-weight:800;}.summary-item span.orange{color:#e8702a;}
.notes-box{padding:9px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:5px;font-size:10px;margin-bottom:14px;}
.doc-footer{margin-top:24px;padding-top:10px;border-top:1px solid #d0d9e4;font-size:9px;color:#6b7f93;display:flex;justify-content:space-between;}
.sig-line{display:inline-block;width:160px;border-bottom:1px solid #1e2d3d;margin-left:8px;}
@media print{body{padding:14px;}}</style></head><body>
<div class="doc-header">
  <div><div class="brand"><span>&#9650;</span> Aric Lynn LLC</div><div class="doc-title">Delivery Schedule</div></div>
  <div class="doc-meta">
    ${sheet.poNumber?`<strong>PO: ${esc(sheet.poNumber)}</strong>`:''}
    <div>Created: ${sheet.createdDate}</div>
    <div>Printed: ${new Date().toLocaleDateString()}</div>
  </div>
</div>
<div class="info-section">
  <div class="info-block">
    <h4>Job / Project</h4>
    <p><strong>${esc(sheet.jobName)}</strong></p>
    ${sheet.customerName?`<p style="margin-top:6px">${esc(sheet.customerName)}${sheet.customerCompany?'<br><em>'+esc(sheet.customerCompany)+'</em>':''}</p>`:''}
    ${sheet.customerEmail?`<p style="color:#2563eb">${esc(sheet.customerEmail)}</p>`:''}
    ${sheet.customerPhone?`<p>${esc(sheet.customerPhone)}</p>`:''}
  </div>
  <div class="info-block">
    <h4>Ship To</h4>
    ${sheet.customerAddress?`<p>${esc(sheet.customerAddress).replace(/\n/g,'<br>')}</p>`:'<p style="color:#6b7f93">—</p>'}
    <p style="margin-top:8px"><strong>Total Order:</strong> ${sheet.totalQuantity} ${sheet.quantityUnit}<br><strong>Order Value:</strong> $${parseFloat(sheet.totalValue).toFixed(2)}</p>
  </div>
</div>
<table>
  <thead><tr><th>#</th><th>Scheduled Date</th><th>Description</th>
    <th style="text-align:right">Qty</th><th style="text-align:right">%</th>
    <th style="text-align:right">Payment</th><th>Status</th><th>Actual Date</th><th>Tracking #</th><th>Notes</th>
  </tr></thead>
  <tbody>${rows||'<tr><td colspan="10" style="text-align:center;color:#6b7f93;padding:16px">No deliveries scheduled.</td></tr>'}</tbody>
  <tfoot><tr class="tfoot-row">
    <td colspan="3">Totals</td>
    <td style="text-align:right">${t.qty} ${sheet.quantityUnit}</td>
    <td style="text-align:right">${t.pct>0?t.pct+'%':''}</td>
    <td style="text-align:right">${t.payment>0?'$'+t.payment.toFixed(2):''}</td>
    <td colspan="4">Delivered: ${t.deliveredQty} &nbsp;|&nbsp; Shipped: ${t.shippedQty} &nbsp;|&nbsp; Pending: ${t.pendingQty}</td>
  </tr></tfoot>
</table>
<div class="summary-bar">
  <div class="summary-item"><label>Total Ordered</label><span>${sheet.totalQuantity} ${sheet.quantityUnit}</span></div>
  <div class="summary-item"><label>Delivered</label><span class="orange">${t.deliveredQty} (${pctDone}%)</span></div>
  <div class="summary-item"><label>Remaining</label><span>${remaining} ${sheet.quantityUnit}</span></div>
  <div class="summary-item"><label>Order Value</label><span class="orange">$${parseFloat(sheet.totalValue).toFixed(2)}</span></div>
</div>
${sheet.notes?`<div class="notes-box"><strong>Notes:</strong> ${esc(sheet.notes)}</div>`:''}
<div class="doc-footer">
  <span>Aric Lynn LLC &mdash; 3D Printing &amp; Consulting</span>
  <span>Received by: <span class="sig-line"></span> Date: <span class="sig-line" style="width:90px"></span></span>
</div></body></html>`;
  }

  /* ── Utilities ──────────────────────────────────────────── */
  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#039;');
  }

  /* ── Init ───────────────────────────────────────────────── */
  function init() {
    load();
    renderMachines();
    refreshMachineSelects();

    // Ensure qnumDisplay exists (referenced by inline oninput handler)
    if (!document.getElementById('qnumDisplay')) {
      const sp = document.createElement('span');
      sp.id = 'qnumDisplay';
      sp.style.display = 'none';
      document.body.appendChild(sp);
    }

    // Gear SVG paths
    const gh = document.getElementById('gearHdr');
    if (gh) gh.setAttribute('d', gearPath(48, 31, 27, 20, 12, .42));
    const gc = document.getElementById('gearCQ');
    if (gc) gc.setAttribute('d', gearPath(54, 36, 30, 22, 12, .42));

    // Date init
    const d = new Date();
    const hdrDate = document.getElementById('hdrDate');
    if (hdrDate) hdrDate.textContent = d.toLocaleDateString('en-US', {year:'numeric', month:'short', day:'numeric'});
    const validUntil = document.getElementById('validUntil');
    if (validUntil) validUntil.value = new Date(d.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const cqDate = document.getElementById('cq_date');
    if (cqDate) cqDate.textContent = d.toLocaleDateString('en-US', {year:'numeric', month:'long', day:'numeric'});

    syncCo();
    addPart();  // create Part 1

    // Global quote field listeners
    ['r_machine','r_labor','r_markup','r_fail','r_min',
     'q_shipping','q_taxPct','q_discPct','q_discFlat','q_rushPct',
     'qnum','clientName','clientCo','clientEmail','clientPhone',
     'clientAddr','validUntil','leadTime','payTerms','delivMethod','poNum','terms'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.addEventListener('input', calc); el.addEventListener('change', calc); }
    });

    // Tab navigation
    document.querySelectorAll('nav button[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Close modals on overlay click
    document.getElementById('machine-modal').addEventListener('click', function(e) {
      if (e.target === this) closeMachineModal();
    });
    document.getElementById('delivery-sheet-modal').addEventListener('click', function(e) {
      if (e.target === this) closeDeliverySheetModal();
    });

    // Machine modal live preview
    ['m-purchase','m-install','m-residual','m-lifespan','m-maint-budget','m-annual-hrs'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateAmortPreview);
    });

    // Show view-btn only on quote tab (starts hidden)
    const vb = document.getElementById('view-btn');
    if (vb) vb.style.display = 'none';
  }

  document.addEventListener('DOMContentLoaded', init);

  /* ── Public API ─────────────────────────────────────────── */
  return {
    // Machines
    openMachineModal,
    closeMachineModal,
    saveMachine,
    deleteMachine,
    onMachineTypeChange,
    // Tab
    switchTab,
    // Quote — exposed for inline HTML handlers
    calc,
    onMatChange,
    togglePartBody,
    clonePart,
    removePart,
    addPart,
    syncCo,
    toggleView,
    saveQuote,
    resetQuote,
    copyQuoteText,
    // History
    toggleHistoryItem,
    deleteQuote,
    clearHistory,
    // Maintenance
    onMaintMachineSelect,
    refreshMaintMachineSelect,
    updateMachineHours,
    addMaintenanceEntry,
    deleteMaintenanceEntry,
    // Delivery
    openDeliverySheetModal,
    closeDeliverySheetModal,
    onDeliveryQuoteLink,
    saveDeliverySheet,
    renderDeliveryList,
    toggleDeliverySheet,
    autoCalcDelivery,
    addDeliveryEntry,
    updateDeliveryEntryStatus,
    deleteDeliveryEntry,
    deleteDeliverySheet,
    printDeliverySheet,
  };
})();
