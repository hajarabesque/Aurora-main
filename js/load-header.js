// Injecte le header partage dans chaque page qui contient <div id="header-slot"></div>
const script = document.currentScript;
const root = script.src.slice(0, script.src.lastIndexOf('/') + 1) + '../';
fetch(root + 'header.html')
    .then(r => r.text())
    .then(html => {
        const slot = document.getElementById('header-slot');
        slot.innerHTML = html;
        // Repare les chemins relatifs (img, liens) pour la page courante
        slot.querySelectorAll('img[src]').forEach(img => {
            img.src = root + img.getAttribute('src');
        });
        slot.querySelectorAll('a[href]').forEach(a => {
            const href = a.getAttribute('href');
            if (href && !href.startsWith('#') && !href.startsWith('http')) {
                a.href = root + href;
            }
        });
        initializeStormMode(slot);
    });

function initializeStormMode(slot) {
    const body = document.body;
    const alert = slot.querySelector('#storm-alert');
    const telemetry = slot.querySelector('#storm-telemetry');
    const normal = slot.querySelector('#storm-normal');
    const status = slot.querySelector('#storm-comms-status');
    const disableButton = slot.querySelector('#storm-disable');
    const enableButton = slot.querySelector('#storm-enable');
    const preferenceNote = slot.querySelector('#storm-preference-note');
    const latency = slot.querySelector('#storm-latency');
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let canPersist = true;
    let enabled = body.classList.contains('mode-degrade');
    let glitchTimer = null;
    let burstTimer = null;

    try {
        const preference = sessionStorage.getItem('aurora-storm-mode');
        if (preference === 'normal') enabled = false;
        if (preference === 'degraded') enabled = true;
    } catch (error) {
        canPersist = false;
        preferenceNote.textContent = 'Le réglage du mode ne peut pas être mémorisé pour cette session.';
    }

    function stopGlitchBursts() {
        window.clearTimeout(glitchTimer);
        window.clearTimeout(burstTimer);
        glitchTimer = null;
        burstTimer = null;
        body.classList.remove('storm-glitch-burst', 'storm-signal-drop');
        body.style.removeProperty('--storm-shift-x');
        body.style.removeProperty('--storm-shift-reverse');
    }

    function scheduleGlitchBurst() {
        if (!enabled || motionPreference.matches || glitchTimer !== null) return;
        glitchTimer = window.setTimeout(() => {
            glitchTimer = null;
            if (!enabled || motionPreference.matches) return;

            const shift = 2 + Math.floor(Math.random() * 5);
            const direction = Math.random() < 0.5 ? -1 : 1;
            const duration = 240 + Math.floor(Math.random() * 300);
            body.style.setProperty('--storm-shift-x', `${shift * direction}px`);
            body.style.setProperty('--storm-shift-reverse', `${shift * direction * -1}px`);
            body.classList.add('storm-glitch-burst');
            if (Math.random() < 0.28) body.classList.add('storm-signal-drop');

            burstTimer = window.setTimeout(() => {
                body.classList.remove('storm-glitch-burst', 'storm-signal-drop');
                body.style.removeProperty('--storm-shift-x');
                body.style.removeProperty('--storm-shift-reverse');
                burstTimer = null;
                scheduleGlitchBurst();
            }, duration);
        }, 2600 + Math.floor(Math.random() * 5200));
    }

    function setMode(nextEnabled, animate = true) {
        enabled = nextEnabled;
        body.classList.toggle('mode-degrade', enabled);
        body.classList.remove('storm-stabilizing');
        if (!enabled && animate) {
            body.classList.add('storm-stabilizing');
            window.setTimeout(() => body.classList.remove('storm-stabilizing'), 900);
        }
        alert.hidden = !enabled;
        telemetry.hidden = !enabled;
        normal.hidden = enabled;
        status.textContent = enabled ? 'COMMUNICATIONS : DÉGRADÉES' : 'COMMUNICATIONS : STABILISÉES';
        disableButton.setAttribute('aria-pressed', String(enabled));
        enableButton.setAttribute('aria-pressed', String(enabled));

        if (enabled) scheduleGlitchBurst();
        else stopGlitchBursts();

        if (canPersist) {
            try {
                sessionStorage.setItem('aurora-storm-mode', enabled ? 'degraded' : 'normal');
            } catch (error) {
                canPersist = false;
                preferenceNote.textContent = 'Le réglage du mode ne peut pas être mémorisé pour cette session.';
            }
        }
    }

    disableButton.addEventListener('click', () => setMode(false));
    enableButton.addEventListener('click', () => setMode(true));
    motionPreference.addEventListener('change', () => {
        if (motionPreference.matches) stopGlitchBursts();
        else if (enabled) scheduleGlitchBurst();
    });
    setMode(enabled, false);

    window.setInterval(() => {
        if (body.classList.contains('mode-degrade')) {
            latency.textContent = `Élevée · ${820 + Math.floor(Math.random() * 121)} ms`;
        }
    }, 5000);
}
