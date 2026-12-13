// Lien « Contester » de l'app : le bon sujet est déjà choisi
if (location.hash === '#contester') {
  const topic = document.querySelector('#s-topic');
  if (topic) topic.value = 'appeal';
}
// Formulaire de contact : envoyé à l'équipe Zembo (Administration → Aide)
document.querySelectorAll('form[data-contact]').forEach((form) => {
  const msg = form.querySelector('.msg');
  const btn = form.querySelector('button');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.className = 'msg';
    btn.disabled = true;
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'Envoi impossible. Réessaie dans quelques minutes.');
      form.reset();
      msg.textContent = form.dataset.done || 'Merci, ton message a bien été envoyé à l’équipe Zembo.';
      msg.className = 'msg ok';
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'msg err';
    } finally {
      btn.disabled = false;
    }
  });
});
