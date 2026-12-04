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
    });
