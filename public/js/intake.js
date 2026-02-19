/* ============================================================
   intake.js – Multi-step form logic for intake.html
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {
  const form        = document.getElementById('intakeForm');
  const successPanel = document.getElementById('successPanel');
  const progressBar  = document.getElementById('formProgress');
  const progressLabel = document.getElementById('progressLabel');
  const totalSections = 9;

  // Pre-fill today's date in signature date field
  const sigDate = document.getElementById('sigDate');
  if (sigDate && !sigDate.value) {
    sigDate.value = new Date().toISOString().split('T')[0];
  }

  /* ----------------------------------------------------------
     Section navigation helpers
  ---------------------------------------------------------- */
  function getActiveSection() {
    return document.querySelector('.form-section.active');
  }

  function getSectionNumber(el) {
    return parseInt(el.dataset.section, 10);
  }

  function goToSection(num) {
    const current = getActiveSection();
    const target  = document.querySelector(`.form-section[data-section="${num}"]`);
    if (!target) return;

    // Validate current section before advancing forward
    if (current && num > getSectionNumber(current)) {
      if (!validateSection(current)) return;
    }

    if (current) current.classList.remove('active');
    target.classList.add('active');
    updateProgress(num);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateProgress(sectionNum) {
    const pct = (sectionNum / totalSections) * 100;
    progressBar.style.width = `${pct}%`;
    progressLabel.textContent = `Section ${sectionNum} of ${totalSections}`;
  }

  /* ----------------------------------------------------------
     Validation
  ---------------------------------------------------------- */
  function validateSection(sectionEl) {
    let valid = true;

    // Required text/email/tel/date/number/select inputs
    sectionEl.querySelectorAll('[required]').forEach(field => {
      field.classList.remove('invalid');
      if (!field.value.trim()) {
        field.classList.add('invalid');
        valid = false;
      }
    });

    // Section 2: at least one capture type must be checked
    if (getSectionNumber(sectionEl) === 2) {
      const checked = sectionEl.querySelectorAll('input[name="captureTypes"]:checked');
      if (checked.length === 0) {
        const grid = sectionEl.querySelector('.check-grid');
        if (grid && !grid.querySelector('.invalid-msg')) {
          const msg = document.createElement('p');
          msg.className = 'invalid-msg';
          msg.style.color = '#dc2626';
          msg.style.fontSize = '.85rem';
          msg.style.marginTop = '.25rem';
          msg.textContent = 'Please select at least one capture type.';
          grid.appendChild(msg);
        }
        valid = false;
      } else {
        const msg = sectionEl.querySelector('.invalid-msg');
        if (msg) msg.remove();
      }
    }

    if (!valid) {
      // Scroll to first invalid field
      const firstInvalid = sectionEl.querySelector('.invalid, .invalid-msg');
      if (firstInvalid) firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    return valid;
  }

  // Clear invalid state on user input
  form.addEventListener('input', e => {
    if (e.target.classList.contains('invalid')) {
      e.target.classList.remove('invalid');
    }
  });
  form.addEventListener('change', e => {
    if (e.target.classList.contains('invalid')) {
      e.target.classList.remove('invalid');
    }
  });

  /* ----------------------------------------------------------
     Wire up Next / Prev buttons
  ---------------------------------------------------------- */
  form.querySelectorAll('.next-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = parseInt(btn.dataset.next, 10);
      goToSection(next);
    });
  });

  form.querySelectorAll('.prev-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const prev = parseInt(btn.dataset.prev, 10);
      const current = getActiveSection();
      if (current) current.classList.remove('active');
      const target = document.querySelector(`.form-section[data-section="${prev}"]`);
      if (target) {
        target.classList.add('active');
        updateProgress(prev);
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  /* ----------------------------------------------------------
     Form submission
  ---------------------------------------------------------- */
  form.addEventListener('submit', async e => {
    e.preventDefault();

    const lastSection = document.querySelector('.form-section[data-section="9"]');
    if (!validateSection(lastSection)) return;

    const payload = buildPayload();

    // Try to POST to the server; fall back gracefully if unavailable
    try {
      const res = await fetch('/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) throw new Error(`Server responded ${res.status}`);
    } catch {
      // Server may not be running; store locally as backup
      const saved = JSON.parse(localStorage.getItem('skyview_submissions') || '[]');
      saved.push({ timestamp: new Date().toISOString(), data: payload });
      localStorage.setItem('skyview_submissions', JSON.stringify(saved));
    }

    // Store last submission for download button
    sessionStorage.setItem('skyview_last_submission', JSON.stringify(payload));

    // Show success panel
    form.style.display = 'none';
    successPanel.style.display = 'block';
    successPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ----------------------------------------------------------
     Build payload from form
  ---------------------------------------------------------- */
  function buildPayload() {
    const data = { submittedAt: new Date().toISOString() };
    const fd   = new FormData(form);

    // Collect all fields; group checkboxes as arrays
    const multiFields = {};
    for (const [key, value] of fd.entries()) {
      if (data[key] !== undefined) {
        // Already exists – turn into array or push
        if (Array.isArray(data[key])) {
          data[key].push(value);
        } else {
          data[key] = [data[key], value];
        }
      } else {
        data[key] = value;
      }
    }

    return data;
  }

  /* ----------------------------------------------------------
     Download JSON button
  ---------------------------------------------------------- */
  const downloadBtn = document.getElementById('downloadJsonBtn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      const payload = sessionStorage.getItem('skyview_last_submission');
      if (!payload) return;
      const blob = new Blob([payload], { type: 'application/json' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `skyview-intake-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }
});
