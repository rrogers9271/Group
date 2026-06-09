/**
 * Additive Manufacturing Pricing Engine – UI & State Management
 */

const App = (() => {

  /* ── State ─────────────────────────────────────────────── */
  const state = {
    machines: [],
    quotes:   [],
    editingMachineId: null,
  };

  /* ── Persistence ────────────────────────────────────────── */
  function save() {
    localStorage.setItem('amp_data', JSON.stringify({ machines: state.machines, quotes: state.quotes }));
  }

  function load() {
    try {
      const raw = localStorage.getItem('amp_data');
      if (raw) {
        const d = JSON.parse(raw);
        state.machines = d.machines || [];
        state.quotes   = d.quotes   || [];
      }
    } catch (e) { console.warn('Failed to load saved data', e); }
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ── Tab Navigation ─────────────────────────────────────── */
  function switchTab(name) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.getElementById('tab-' + name).classList.add('active');
    document.querySelector(`nav button[data-tab="${name}"]`).classList.add('active');

    if (name === 'quote')       { refreshMachineSelects(); liveCalc(); }
    if (name === 'maintenance') { refreshMaintMachineSelect(); }
    if (name === 'history')     { renderHistory(); }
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

    // Attach live preview
    ['m-purchase','m-install','m-residual','m-lifespan'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateAmortPreview);
    });
  }

  function closeMachineModal() {
    document.getElementById('machine-modal').classList.remove('open');
  }

  function updateAmortPreview() {
    const purchase  = parseFloat(document.getElementById('m-purchase').value)  || 0;
    const install   = parseFloat(document.getElementById('m-install').value)   || 0;
    const residual  = parseFloat(document.getElementById('m-residual').value)  || 0;
    const lifespan  = parseFloat(document.getElementById('m-lifespan').value)  || 0;
    const budget    = parseFloat(document.getElementById('m-maint-budget').value) || 0;
    const annHrs    = parseFloat(document.getElementById('m-annual-hrs').value) || 2000;

    const prev = document.getElementById('m-amort-preview');
    if (lifespan > 0) {
      const amortPerHr = (purchase + install - residual) / lifespan;
      const maintPerHr  = budget / annHrs;
      prev.innerHTML = `Amort: <b>${PricingEngine.fmt(amortPerHr)}/hr</b> &nbsp;|&nbsp; Maint: <b>${PricingEngine.fmt(maintPerHr)}/hr</b>`;
    } else {
      prev.textContent = '—';
    }
  }

  function onMachineTypeChange() { /* nothing special for now */ }

  function saveMachine() {
    const name    = document.getElementById('m-name').value.trim();
    const type    = document.getElementById('m-type').value;
    const lifespan = parseFloat(document.getElementById('m-lifespan').value);

    if (!name)          { alert('Please enter a machine name.'); return; }
    if (!lifespan || lifespan <= 0) { alert('Expected lifespan must be greater than 0.'); return; }

    const machine = {
      id:                   state.editingMachineId || uid(),
      name,
      type,
      purchasePrice:        parseFloat(document.getElementById('m-purchase').value)     || 0,
      installationCost:     parseFloat(document.getElementById('m-install').value)      || 0,
      residualValue:        parseFloat(document.getElementById('m-residual').value)     || 0,
      expectedLifespanHours: lifespan,
      hoursUsed:            parseFloat(document.getElementById('m-hours-used').value)   || 0,
      powerConsumptionKw:   parseFloat(document.getElementById('m-power').value)        || 0,
      operatorRate:         parseFloat(document.getElementById('m-op-rate').value)      || 0,
      annualOperatingHours: parseFloat(document.getElementById('m-annual-hrs').value)   || 2000,
      annualMaintenanceBudget: parseFloat(document.getElementById('m-maint-budget').value) || 0,
      maintenanceLog:       [],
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
      const amortHr = PricingEngine.getAmortizationPerHour(m);
      const maintHr = PricingEngine.getMaintenancePerHour(m);
      const totalHr = amortHr + maintHr;
      const pct     = m.expectedLifespanHours > 0 ? Math.min(100, (m.hoursUsed || 0) / m.expectedLifespanHours * 100) : 0;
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
          <div style="margin-top:10px; background:#eef2f7; border-radius:20px; height:6px; overflow:hidden">
            <div style="background:var(--orange); height:100%; width:${pct}%; border-radius:20px; transition:width .4s"></div>
          </div>
          <div class="text-sm text-muted mt-8">${pct.toFixed(1)}% of lifespan used</div>
          <div class="machine-actions">
            <button class="btn btn-ghost btn-sm" onclick="App.openMachineModal('${m.id}')">&#9998; Edit</button>
            <button class="btn btn-danger btn-sm" onclick="App.deleteMachine('${m.id}')">&#128465; Delete</button>
          </div>
        </div>`;
    }).join('');
  }

  /* ── Quote Form ─────────────────────────────────────────── */
  function refreshMachineSelects() {
    const selects = ['q-machine', 'maint-machine-select'];
    selects.forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = '<option value="">— Select a machine —</option>' +
        state.machines.map(m => `<option value="${m.id}"${m.id===cur?' selected':''}>${esc(m.name)} (${m.type})</option>`).join('');
    });

    const noMachine = document.getElementById('no-machine-alert');
    if (noMachine) noMachine.classList.toggle('hidden', state.machines.length > 0);
  }

  function onMachineSelect() {
    const machineId = document.getElementById('q-machine').value;
    const m = state.machines.find(x => x.id === machineId);
    const rateCard = document.getElementById('machine-rate-card');
    const rateInfo = document.getElementById('machine-rate-info');
    const noteEl   = document.getElementById('q-operator-rate-note');

    if (m) {
      const amortHr = PricingEngine.getAmortizationPerHour(m);
      const maintHr = PricingEngine.getMaintenancePerHour(m);
      const usesActual = PricingEngine.getActualMaintenanceCostTotal(m) != null && (m.hoursUsed || 0) > 0;

      rateInfo.innerHTML = `
        <div class="breakdown-row"><span class="breakdown-label">Amortization rate</span><span class="breakdown-value">${PricingEngine.fmt(amortHr)}/hr</span></div>
        <div class="breakdown-row"><span class="breakdown-label">Maintenance rate</span><span class="breakdown-value">${PricingEngine.fmt(maintHr)}/hr <span class="text-muted text-sm">(${usesActual ? 'from log' : 'from budget'})</span></span></div>
        <div class="breakdown-row"><span class="breakdown-label">Total machine $/hr</span><span class="breakdown-value text-orange">${PricingEngine.fmt(amortHr + maintHr)}/hr</span></div>
        <div class="breakdown-row"><span class="breakdown-label">Power draw</span><span class="breakdown-value">${m.powerConsumptionKw||0} kW</span></div>
      `;
      rateCard.style.display = 'block';
      noteEl.textContent = `Operator rate: ${PricingEngine.fmt(m.operatorRate || 0)}/hr (applied to setup & post-processing)`;

      // Populate material presets based on machine type
      populateMatPresets(m.type);
    } else {
      rateCard.style.display = 'none';
      noteEl.textContent = '';
      populateMatPresets('FDM');
    }
    liveCalc();
  }

  function populateMatPresets(techType) {
    const presets = PricingEngine.MATERIAL_PRESETS[techType] || PricingEngine.MATERIAL_PRESETS.FDM;
    const supPresets = techType === 'FDM' ? PricingEngine.MATERIAL_PRESETS.FDM_SUPPORT : [
      { name: 'None', costPerKg: 0, unit: 'g' },
      { name: 'Custom', costPerKg: 0, unit: 'g' },
    ];

    const matSel = document.getElementById('q-mat-preset');
    matSel.innerHTML = '<option value="">— Select preset —</option>' +
      presets.map(p => `<option value="${esc(p.name)}" data-cpu="${PricingEngine.presetCostPerUnit(p)}" data-unit="${p.unit}">${esc(p.name)}</option>`).join('');

    const supSel = document.getElementById('q-sup-preset');
    supSel.innerHTML = '<option value="">— Select preset —</option>' +
      supPresets.map(p => `<option value="${esc(p.name)}" data-cpu="${PricingEngine.presetCostPerUnit(p)}" data-unit="${p.unit}" ${p.costPerKg === null ? 'data-breakaway="1"' : ''}>${esc(p.name)}</option>`).join('');
  }

  function onPrimaryMatPreset() {
    const sel  = document.getElementById('q-mat-preset');
    const opt  = sel.options[sel.selectedIndex];
    if (!opt || !opt.value) return;
    const cpu  = parseFloat(opt.dataset.cpu) || 0;
    const unit = opt.dataset.unit || 'g';
    document.getElementById('q-mat-cost').value = (cpu * 1000).toFixed(3);
    document.getElementById('q-mat-cost-unit').value = 'per_kg';
    const qtyUnit = document.getElementById('q-mat-qty-unit');
    if (qtyUnit) qtyUnit.textContent = unit;
    liveCalc();
  }

  function onSupportPreset() {
    const sel  = document.getElementById('q-sup-preset');
    const opt  = sel.options[sel.selectedIndex];
    if (!opt || !opt.value) return;
    const cpu  = parseFloat(opt.dataset.cpu) || 0;
    const unit = opt.dataset.unit || 'g';
    document.getElementById('q-sup-cost').value = (cpu * 1000).toFixed(3);
    document.getElementById('q-sup-cost-unit').value = 'per_kg';
    const qtyUnit = document.getElementById('q-sup-qty-unit');
    if (qtyUnit) qtyUnit.textContent = unit;
    liveCalc();
  }

  function onSupportToggle() {
    const enabled = document.getElementById('q-support-enabled').checked;
    const block   = document.getElementById('support-block');
    const row     = document.getElementById('bd-support-row');
    block.classList.toggle('hidden', !enabled);
    if (row) row.style.display = enabled ? '' : 'none';
    liveCalc();
  }

  function clearQuoteForm() {
    ['q-job-name','q-mat-cost','q-mat-qty','q-mat-name','q-sup-cost','q-sup-qty','q-sup-name',
     'q-run-time','q-setup-time','q-post-time','q-shipping','q-misc','q-notes'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('q-elec-rate').value = '0.12';
    document.getElementById('q-overhead').value  = '15';
    document.getElementById('q-margin').value    = '25';
    document.getElementById('q-support-enabled').checked = false;
    onSupportToggle();
    liveCalc();
  }

  /* ── Live Calculation ───────────────────────────────────── */
  function liveCalc() {
    const machineId = document.getElementById('q-machine').value;
    const machine   = state.machines.find(m => m.id === machineId) || {
      purchasePrice: 0, installationCost: 0, residualValue: 0, expectedLifespanHours: 1,
      hoursUsed: 0, powerConsumptionKw: 0, operatorRate: 0,
      annualOperatingHours: 2000, annualMaintenanceBudget: 0, maintenanceLog: []
    };

    const supportEnabled = document.getElementById('q-support-enabled').checked;

    const supSel = document.getElementById('q-sup-preset');
    const supOpt = supSel ? supSel.options[supSel.selectedIndex] : null;
    const isBreakaway = supOpt && supOpt.dataset && supOpt.dataset.breakaway === '1';

    const quoteData = {
      primaryMaterial: {
        enabled:  true,
        cost:     document.getElementById('q-mat-cost').value,
        costUnit: document.getElementById('q-mat-cost-unit').value,
        quantity: document.getElementById('q-mat-qty').value,
      },
      supportMaterial: {
        enabled:    supportEnabled,
        isBreakaway,
        cost:     document.getElementById('q-sup-cost').value,
        costUnit: document.getElementById('q-sup-cost-unit').value,
        quantity: document.getElementById('q-sup-qty').value,
      },
      machineRunTime:      document.getElementById('q-run-time').value,
      setupTime:           document.getElementById('q-setup-time').value,
      postProcessingTime:  document.getElementById('q-post-time').value,
      electricityRate:     document.getElementById('q-elec-rate').value,
      shippingCost:        document.getElementById('q-shipping').value,
      miscCost:            document.getElementById('q-misc').value,
      overheadPercent:     document.getElementById('q-overhead').value,
      profitMarginPercent: document.getElementById('q-margin').value,
    };

    const r = PricingEngine.calculate(quoteData, machine);

    // Update breakdown display
    setText('bd-mat-primary',   PricingEngine.fmt(r.primaryMaterialCost));
    setText('bd-mat-support',   PricingEngine.fmt(r.supportMaterialCost));
    setText('bd-amort',         PricingEngine.fmt(r.amortizationCost));
    setText('bd-amort-hr',      `${PricingEngine.fmt(r.amortPerHour)}/hr`);
    setText('bd-maint',         PricingEngine.fmt(r.maintenanceCost));
    setText('bd-maint-hr',      `${PricingEngine.fmt(r.maintPerHour)}/hr`);
    setText('bd-energy',        PricingEngine.fmt(r.energyCost));
    setText('bd-labor-setup',   PricingEngine.fmt(r.setupLaborCost));
    setText('bd-labor-post',    PricingEngine.fmt(r.postProcLaborCost));
    setText('bd-shipping',      PricingEngine.fmt(r.shippingCost));
    setText('bd-misc',          PricingEngine.fmt(r.miscCost));
    setText('bd-overhead',      PricingEngine.fmt(r.overheadCost));
    setText('bd-overhead-pct',  quoteData.overheadPercent);
    setText('bd-total-cost',    PricingEngine.fmt(r.totalCost));
    setText('bd-profit',        PricingEngine.fmt(r.profit));
    setText('bd-margin-pct',    quoteData.profitMarginPercent);
    setText('bd-selling-price', PricingEngine.fmt(r.sellingPrice));
    setText('bd-margin-actual', `${r.profitMarginActual.toFixed(1)}% actual margin`);

    renderCostBars(r);
  }

  function renderCostBars(r) {
    const barsEl = document.getElementById('cost-bars');
    if (!barsEl) return;

    const items = [
      { label: 'Material',  value: r.totalMaterialCost, cls: 'bar-material' },
      { label: 'Machine',   value: r.machineCost,        cls: 'bar-machine'  },
      { label: 'Labor',     value: r.totalLaborCost,     cls: 'bar-labor'    },
      { label: 'Energy',    value: r.energyCost,         cls: 'bar-energy'   },
      { label: 'Shipping',  value: r.shippingCost,       cls: 'bar-shipping' },
      { label: 'Overhead',  value: r.overheadCost,       cls: 'bar-overhead' },
    ].filter(i => i.value > 0);

    const max = Math.max(...items.map(i => i.value), 0.01);

    barsEl.innerHTML = items.map(item => {
      const pct = (item.value / max * 100).toFixed(1);
      const ofTotal = r.sellingPrice > 0 ? (item.value / r.sellingPrice * 100).toFixed(1) : '0.0';
      return `<div class="bar-item">
        <span class="bar-label">${item.label}</span>
        <span class="bar-track"><span class="bar-fill ${item.cls}" style="width:${pct}%"></span></span>
        <span class="bar-pct">${ofTotal}%</span>
      </div>`;
    }).join('');
  }

  /* ── Save & Print Quote ─────────────────────────────────── */
  function saveQuote() {
    const jobName = document.getElementById('q-job-name').value.trim();
    if (!jobName) { alert('Please enter a job name before saving.'); return; }

    const machineId = document.getElementById('q-machine').value;
    const machine   = state.machines.find(m => m.id === machineId) || null;

    const supportEnabled = document.getElementById('q-support-enabled').checked;
    const supSel = document.getElementById('q-sup-preset');
    const supOpt = supSel ? supSel.options[supSel.selectedIndex] : null;
    const isBreakaway = supOpt && supOpt.dataset && supOpt.dataset.breakaway === '1';

    const quoteData = {
      primaryMaterial: {
        enabled:  true,
        name:     document.getElementById('q-mat-name').value || document.getElementById('q-mat-preset').value || 'Custom',
        cost:     document.getElementById('q-mat-cost').value,
        costUnit: document.getElementById('q-mat-cost-unit').value,
        quantity: document.getElementById('q-mat-qty').value,
        unit:     document.getElementById('q-mat-qty-unit').textContent,
      },
      supportMaterial: {
        enabled:    supportEnabled,
        isBreakaway,
        name:     document.getElementById('q-sup-name').value || document.getElementById('q-sup-preset').value || '',
        cost:     document.getElementById('q-sup-cost').value,
        costUnit: document.getElementById('q-sup-cost-unit').value,
        quantity: document.getElementById('q-sup-qty').value,
        unit:     document.getElementById('q-sup-qty-unit').textContent,
      },
      machineRunTime:      document.getElementById('q-run-time').value,
      setupTime:           document.getElementById('q-setup-time').value,
      postProcessingTime:  document.getElementById('q-post-time').value,
      electricityRate:     document.getElementById('q-elec-rate').value,
      shippingCost:        document.getElementById('q-shipping').value,
      miscCost:            document.getElementById('q-misc').value,
      overheadPercent:     document.getElementById('q-overhead').value,
      profitMarginPercent: document.getElementById('q-margin').value,
      notes:               document.getElementById('q-notes').value,
    };

    const breakdown = PricingEngine.calculate(quoteData, machine || {
      purchasePrice: 0, installationCost: 0, residualValue: 0, expectedLifespanHours: 1,
      hoursUsed: 0, powerConsumptionKw: 0, operatorRate: 0,
      annualOperatingHours: 2000, annualMaintenanceBudget: 0, maintenanceLog: []
    });

    const quote = {
      id:          uid(),
      jobName,
      date:        document.getElementById('q-date').value || new Date().toISOString().slice(0, 10),
      machineName: machine ? machine.name : '(no machine)',
      machineType: machine ? machine.type : '',
      machineId,
      quoteData,
      breakdown,
    };

    state.quotes.unshift(quote);
    save();

    alert(`Quote "${jobName}" saved!`);
    switchTab('history');
  }

  function printQuote() {
    window.print();
  }

  /* ── Quote History ──────────────────────────────────────── */
  function renderHistory() {
    const el = document.getElementById('quote-history-list');
    const btn = document.getElementById('clear-history-btn');

    if (state.quotes.length === 0) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">&#128203;</div><p>No quotes saved yet.<br>Create and save a quote to see it here.</p></div>`;
      btn.style.display = 'none';
      return;
    }

    btn.style.display = '';
    el.innerHTML = state.quotes.map(q => {
      const r = q.breakdown;
      return `
      <div class="quote-history-item">
        <div class="quote-history-header" onclick="toggleHistoryItem('${q.id}')">
          <div>
            <div class="quote-history-title">${esc(q.jobName)}</div>
            <div class="quote-history-meta">${q.date} &bull; ${esc(q.machineName)} ${q.machineType ? '('+esc(q.machineType)+')' : ''}</div>
          </div>
          <div style="text-align:right">
            <div class="quote-history-price">${PricingEngine.fmt(r.sellingPrice)}</div>
            <div class="text-sm text-muted">Cost: ${PricingEngine.fmt(r.totalCost)}</div>
          </div>
        </div>
        <div id="hist-${q.id}" class="quote-history-body">
          ${renderBreakdownTable(q)}
          <div style="margin-top:12px" class="btn-group">
            <button class="btn btn-ghost btn-sm" onclick="App.deleteQuote('${q.id}')">&#128465; Delete</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function renderBreakdownTable(q) {
    const r  = q.breakdown;
    const qd = q.quoteData;
    const pm = qd.primaryMaterial;
    const sm = qd.supportMaterial;

    const rows = [
      ['Primary Material',         PricingEngine.fmt(r.primaryMaterialCost),  pm.name ? `${pm.quantity}${pm.unit} × ${pm.name}` : ''],
      sm.enabled ? ['Support Material', PricingEngine.fmt(r.supportMaterialCost), sm.name ? `${sm.quantity}${sm.unit} × ${sm.name}` : ''] : null,
      ['Amortization',             PricingEngine.fmt(r.amortizationCost),     `${qd.machineRunTime} hrs × ${PricingEngine.fmt(r.amortPerHour)}/hr`],
      ['Maintenance',              PricingEngine.fmt(r.maintenanceCost),      `${qd.machineRunTime} hrs × ${PricingEngine.fmt(r.maintPerHour)}/hr`],
      ['Energy',                   PricingEngine.fmt(r.energyCost),           ''],
      ['Setup Labor',              PricingEngine.fmt(r.setupLaborCost),       `${qd.setupTime} hrs`],
      ['Post-Process Labor',       PricingEngine.fmt(r.postProcLaborCost),    `${qd.postProcessingTime} hrs`],
      ['Shipping',                 PricingEngine.fmt(r.shippingCost),         ''],
      r.miscCost > 0 ? ['Misc / Consumables', PricingEngine.fmt(r.miscCost), ''] : null,
      [`Overhead (${qd.overheadPercent}%)`, PricingEngine.fmt(r.overheadCost), ''],
    ].filter(Boolean);

    const rowsHtml = rows.map(([label, val, note]) =>
      `<tr><td>${label}</td><td class="text-muted text-sm">${note}</td><td class="text-right">${val}</td></tr>`
    ).join('');

    const notes = qd.notes ? `<div class="alert alert-info mt-8" style="font-size:12px">&#128172; ${esc(qd.notes)}</div>` : '';

    return `
      <table class="data-table">
        <thead><tr><th>Item</th><th>Detail</th><th class="text-right">Cost</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="border-top:2px solid var(--border)"><td class="fw-700">Total Cost</td><td></td><td class="text-right fw-700">${PricingEngine.fmt(r.totalCost)}</td></tr>
          <tr><td class="text-green fw-700">Profit (${qd.profitMarginPercent}%)</td><td></td><td class="text-right text-green fw-700">${PricingEngine.fmt(r.profit)}</td></tr>
          <tr style="background:var(--dark); color:#fff"><td class="fw-700" style="color:#fff">Selling Price</td><td></td><td class="text-right fw-700" style="color:var(--orange); font-size:16px">${PricingEngine.fmt(r.sellingPrice)}</td></tr>
        </tfoot>
      </table>
      ${notes}`;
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

    const statsEl    = document.getElementById('maint-stats');
    const formEl     = document.getElementById('maint-log-form');
    const tableCard  = document.getElementById('maint-log-table-card');
    const hoursCard  = document.getElementById('maint-hours-card');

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

    // Today's date as default
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById('maint-date').value = today;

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
    const log      = m.maintenanceLog || [];
    const total    = log.reduce((s, e) => s + (parseFloat(e.cost) || 0), 0);
    const hoursUsed = m.hoursUsed || 0;
    const actualPerHr = hoursUsed > 0 && log.length > 0 ? total / hoursUsed : null;
    const budgetPerHr = (m.annualMaintenanceBudget || 0) / (m.annualOperatingHours || 2000);

    const statsEl = document.getElementById('maint-stats');
    statsEl.innerHTML = `
      <div class="stat-card">
        <div class="stat-card-label">Log Entries</div>
        <div class="stat-card-value">${log.length}</div>
        <div class="stat-card-sub">maintenance events</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Total Cost</div>
        <div class="stat-card-value">${PricingEngine.fmt(total)}</div>
        <div class="stat-card-sub">from log</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Hours Used</div>
        <div class="stat-card-value">${hoursUsed.toFixed(0)}</div>
        <div class="stat-card-sub">of ${(m.expectedLifespanHours||0).toLocaleString()} hr lifespan</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Actual $/hr</div>
        <div class="stat-card-value">${actualPerHr != null ? PricingEngine.fmt(actualPerHr) : '—'}</div>
        <div class="stat-card-sub">${actualPerHr != null ? 'used in quotes' : 'budget: '+PricingEngine.fmt(budgetPerHr)+'/hr'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Amort. Rate</div>
        <div class="stat-card-value">${PricingEngine.fmt(PricingEngine.getAmortizationPerHour(m))}</div>
        <div class="stat-card-sub">per hour</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Total $/hr</div>
        <div class="stat-card-value text-orange">${PricingEngine.fmt(PricingEngine.getAmortizationPerHour(m) + PricingEngine.getMaintenancePerHour(m))}</div>
        <div class="stat-card-sub">amort + maint</div>
      </div>
    `;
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

    const totalCost = log.reduce((s, e) => s + (parseFloat(e.cost) || 0), 0);
    total.textContent = PricingEngine.fmt(totalCost);
  }

  function maintCategoryBadge(cat) {
    const map = {
      'Scheduled': 'badge-fdm',
      'Unscheduled': 'badge-metal',
      'Consumable': 'badge-sla',
      'Upgrade': 'badge-sls',
      'Inspection': 'badge-other',
    };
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
      id:           uid(),
      date,
      category:     document.getElementById('maint-category').value,
      description:  desc,
      cost,
      hoursAtEvent: parseFloat(document.getElementById('maint-hours-at').value) || 0,
    };

    if (!m.maintenanceLog) m.maintenanceLog = [];
    m.maintenanceLog.push(entry);
    save();

    // Clear form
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
    populateMatPresets('FDM');

    // Set today's date on quote form
    document.getElementById('q-date').value = new Date().toISOString().slice(0, 10);

    // Tab navigation
    document.querySelectorAll('nav button[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Close modal on overlay click
    document.getElementById('machine-modal').addEventListener('click', function(e) {
      if (e.target === this) closeMachineModal();
    });

    // Machine modal live preview
    ['m-purchase','m-install','m-residual','m-lifespan','m-maint-budget','m-annual-hrs'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateAmortPreview);
    });

    liveCalc();
  }

  document.addEventListener('DOMContentLoaded', init);

  // Expose public API
  return {
    openMachineModal,
    closeMachineModal,
    saveMachine,
    deleteMachine,
    onMachineTypeChange,
    switchTab,
    liveCalc,
    onMachineSelect,
    onPrimaryMatPreset,
    onSupportPreset,
    onSupportToggle,
    clearQuoteForm,
    saveQuote,
    printQuote,
    toggleHistoryItem,
    deleteQuote,
    clearHistory,
    onMaintMachineSelect,
    refreshMaintMachineSelect,
    updateMachineHours,
    addMaintenanceEntry,
    deleteMaintenanceEntry,
  };
})();
