// An optional project module is appended at export. Game text is always
// assigned as text content, including when used by a custom wrapper.
export function mount(canvas, game) {
    for (const label of document.querySelectorAll('[data-tenon-name]')) label.textContent = game;
    const title = document.title;
    document.title = !title || title==='Tenon' ? game + ' · Tenon' : title.split('{{TENON_TITLE}}').join(game);
    document.dispatchEvent(new CustomEvent('tenon-ready',{detail:{game,canvas}}));
}
