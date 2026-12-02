const form = document.getElementById('options-form');
const tokenInput = document.getElementById('token');
const collectionInput = document.getElementById('collectionId');
const cacheMinutesInput = document.getElementById('cacheMinutes');
const statusDiv = document.getElementById('status');

async function loadOptions() {
  const { raindropConfig } = await browser.storage.local.get('raindropConfig');
  if (!raindropConfig) return;

  tokenInput.value = raindropConfig.token || '';
  collectionInput.value = raindropConfig.collectionId ?? '0';
  cacheMinutesInput.value = raindropConfig.cacheMinutes ?? 30;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const newConfig = {
    token: tokenInput.value.trim(),
    collectionId: collectionInput.value.trim() || '0',
    cacheMinutes: Math.max(1, Number(cacheMinutesInput.value) || 30)
  };

  // Guardamos configuración y limpiamos caché previa para aplicar cambios de inmediato
  await browser.storage.local.set({
    raindropConfig: newConfig,
    raindropCache: null
  });

  statusDiv.textContent = 'Configuració desada i memòria cau reiniciada.';
  setTimeout(() => { statusDiv.textContent = ''; }, 2500);
});

loadOptions();