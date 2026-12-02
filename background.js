const PER_PAGE = 50;
const DEFAULT_CACHE_MINUTES = 30;

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function fetchAllLinks(token, collectionId) {
  const links = [];
  let page = 0;
  let hasMore = true;

  while (hasMore) {
    const url = `https://api.raindrop.io/rest/v1/raindrops/${encodeURIComponent(collectionId)}?perpage=${PER_PAGE}&page=${page}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      throw new Error(`API_ERROR_${response.status}`);
    }

    const data = await response.json();
    const pageLinks = (data.items || [])
      .map((item) => item.link)
      .filter((link) => typeof link === 'string' && /^https?:\/\//i.test(link));

    links.push(...pageLinks);

    if (!data.items || data.items.length < PER_PAGE) {
      hasMore = false;
    } else {
      page++;
    }
  }

  return links;
}

async function getRandomRaindropUrl(forceRefresh = false) {
  const { raindropConfig, raindropCache } = await browser.storage.local.get([
    'raindropConfig',
    'raindropCache'
  ]);

  const token = raindropConfig?.token?.trim();
  if (!token) {
    throw new Error('NO_TOKEN');
  }

  const collectionId = String(raindropConfig?.collectionId ?? '0').trim() || '0';
  const cacheMinutes = Math.max(1, Number(raindropConfig?.cacheMinutes) || DEFAULT_CACHE_MINUTES);
  const ttlMs = cacheMinutes * 60 * 1000;
  const now = Date.now();

  const cacheValid =
    !forceRefresh &&
    raindropCache &&
    raindropCache.collectionId === collectionId &&
    Array.isArray(raindropCache.queue) &&
    typeof raindropCache.fetchedAt === 'number' &&
    now - raindropCache.fetchedAt < ttlMs;

  let queue = cacheValid ? [...raindropCache.queue] : [];
  let fetchedAt = cacheValid ? raindropCache.fetchedAt : now;

  // Si la caché caducó o está vacía, refrescamos desde la API
  if (queue.length === 0) {
    const freshLinks = await fetchAllLinks(token, collectionId);
    if (freshLinks.length === 0) {
      throw new Error('NO_RAINDROPS');
    }
    queue = shuffleArray(freshLinks);
    fetchedAt = now;
  }

  const nextUrl = queue.pop();

  await browser.storage.local.set({
    raindropCache: {
      collectionId,
      fetchedAt,
      queue
    }
  });

  return nextUrl;
}

function isRedirectableNewTabUrl(url = '') {
  return (
    url === '' ||
    url === 'about:newtab' ||
    url === 'about:home' ||
    url === 'about:blank'
  );
}

async function redirectTabIfNewWindowTab(tab) {
  if (!tab || tab.id === browser.tabs.TAB_ID_NONE) return;

  // Verificamos que sea la primera pestaña de la ventana y que siga en página inicial
  const winTabs = await browser.tabs.query({ windowId: tab.windowId });
  if (!winTabs.length || winTabs[0].id !== tab.id) return;

  const currentTab = winTabs[0];
  if (!isRedirectableNewTabUrl(currentTab.url)) return;

  const randomUrl = await getRandomRaindropUrl(false);
  await browser.tabs.update(currentTab.id, {
    url: randomUrl,
    loadReplace: true
  });
}

// Se dispara al crear una ventana nueva (no al abrir una pestaña en una ventana ya existente)
browser.windows.onCreated.addListener(async (win) => {
  if (win.type !== 'normal' || win.incognito) return;

  try {
    const tabs = await browser.tabs.query({ windowId: win.id });
    if (tabs.length > 0 && isRedirectableNewTabUrl(tabs[0].url)) {
      await redirectTabIfNewWindowTab(tabs[0]);
      return;
    }

    // Respaldo breve por si la pestaña inicial aún está terminando de crearse
    const tabId = tabs[0]?.id;
    if (!tabId) return;

    const onUpdated = async (updatedTabId, changeInfo, updatedTab) => {
      if (updatedTabId !== tabId) return;
      if (changeInfo.url || changeInfo.status === 'complete') {
        browser.tabs.onUpdated.removeListener(onUpdated);
        try {
          await redirectTabIfNewWindowTab(updatedTab);
        } catch (err) {
          handleError(err);
        }
      }
    };

    browser.tabs.onUpdated.addListener(onUpdated);
    setTimeout(() => browser.tabs.onUpdated.removeListener(onUpdated), 5000);
  } catch (err) {
    handleError(err);
  }
});

// Botón en la barra para forzar un enlace aleatorio nuevo en la pestaña activa
browser.browserAction.onClicked.addListener(async (tab) => {
  try {
    const randomUrl = await getRandomRaindropUrl(false);
    await browser.tabs.update(tab.id, { url: randomUrl, loadReplace: true });
  } catch (err) {
    if (err.message === 'NO_TOKEN') {
      browser.runtime.openOptionsPage();
    } else {
      handleError(err);
    }
  }
});

function handleError(error) {
  if (error.message === 'NO_TOKEN') {
    console.log('Raindrom: Configura primero el token en las opciones del complemento.');
  } else {
    console.error('Raindrom error:', error);
  }
}