// Carrousel de la page d'accueil : image active au centre,
// images précédente / suivante visibles de chaque côté.
document.querySelectorAll('[data-carrousel]').forEach(carrousel => {
    const slides = [...carrousel.querySelectorAll('.slide')];
    const points = carrousel.parentElement.querySelector('.carrousel-points');
    const total = slides.length;
    let actuel = 0;

    // Fond flouté : on passe l'adresse complète de l'image au CSS
    slides.forEach(slide => {
        const img = slide.querySelector('img');
        if (img) slide.style.setProperty('--img', `url("${img.src}")`);
    });

    // Un point de navigation par image
    const boutonsPoints = slides.map((_, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'carrousel-point';
        b.setAttribute('aria-label', `Image ${i + 1} sur ${total}`);
        b.addEventListener('click', () => afficher(i));
        points.appendChild(b);
        return b;
    });

    function afficher(index) {
        actuel = (index + total) % total;
        const prec = (actuel - 1 + total) % total;
        const suiv = (actuel + 1) % total;

        slides.forEach((slide, i) => {
            slide.classList.toggle('is-active', i === actuel);
            slide.classList.toggle('is-prev', i === prec && total > 1);
            slide.classList.toggle('is-next', i === suiv && total > 2);
            slide.setAttribute('aria-hidden', i === actuel ? 'false' : 'true');
        });
        boutonsPoints.forEach((b, i) => b.setAttribute('aria-current', i === actuel ? 'true' : 'false'));
    }

    carrousel.querySelector('.carrousel-prec').addEventListener('click', () => afficher(actuel - 1));
    carrousel.querySelector('.carrousel-suiv').addEventListener('click', () => afficher(actuel + 1));

    // Clic sur une image latérale : elle passe au centre
    slides.forEach((slide, i) => slide.addEventListener('click', () => {
        if (aGlisse) return; // un glissement n'est pas un clic
        if (i !== actuel) afficher(i);
    }));

    // Flèches du clavier quand le carrousel a le focus
    carrousel.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') afficher(actuel - 1);
        if (e.key === 'ArrowRight') afficher(actuel + 1);
    });

    // Glisser du doigt sur mobile
    let departX = null;
    let aGlisse = false;
    carrousel.addEventListener('pointerdown', e => {
        departX = e.clientX;
        aGlisse = false;
    });
    carrousel.addEventListener('pointerup', e => {
        if (departX === null) return;
        const dx = e.clientX - departX;
        if (Math.abs(dx) > 40) {
            aGlisse = true;
            afficher(actuel + (dx < 0 ? 1 : -1));
        }
        departX = null;
    });

    afficher(0);
    // Pas d'animation au chargement : on active les transitions ensuite
    requestAnimationFrame(() => requestAnimationFrame(() => carrousel.classList.add('est-pret')));
});
