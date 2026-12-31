/** This module runs in the exported page. Keep extension code self-contained
 * so the same release works offline. */
document.addEventListener('tenon-ready', event => {
    const {game} = event.detail;
    document.querySelector('.imprint')?.setAttribute('title',game);
});
