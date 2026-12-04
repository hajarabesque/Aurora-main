// Vitrine de la galerie : ouvre les visuels dans une visionneuse plein écran.
// Sans JavaScript, chaque vignette reste un simple lien vers l'image.
const items = [...document.querySelectorAll('.vitrine-item')];
const visionneuse = document.querySelector('.visionneuse');

if (visionneuse && items.length && typeof visionneuse.showModal === 'function') {
    const img = visionneuse.querySelector('img');
    const legende = visionneuse.querySelector('figcaption');
    let actuel = 0;

    function afficher(index) {
        actuel = (index + items.length) % items.length;
        const item = items[actuel];
        const vignette = item.querySelector('img');
        img.src = item.href;
        img.alt = vignette.alt;
        legende.textContent = item.querySelector('.vitrine-legende').textContent;
    }

    items.forEach((item, i) => item.addEventListener('click', e => {
        e.preventDefault();
        afficher(i);
        visionneuse.showModal();
    }));

    visionneuse.querySelector('.visionneuse-fermer').addEventListener('click', () => visionneuse.close());
    visionneuse.querySelector('.visionneuse-prec').addEventListener('click', () => afficher(actuel - 1));
    visionneuse.querySelector('.visionneuse-suiv').addEventListener('click', () => afficher(actuel + 1));

    // Clic sur le fond sombre : fermeture
    visionneuse.addEventListener('click', e => {
        if (e.target === visionneuse) visionneuse.close();
    });

    // Flèches du clavier (Échap ferme nativement le <dialog>)
    visionneuse.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') afficher(actuel - 1);
        if (e.key === 'ArrowRight') afficher(actuel + 1);
    });
}
