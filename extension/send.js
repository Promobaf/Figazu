if (typeof importScripts === 'function') importScripts('figma-tab.js');

const extension = globalThis.browser ?? globalThis.chrome;
extension.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== extension.runtime.id || sender.url !== extension.runtime.getURL('popup.html') || msg.type !== 'send-page') return;
  (async () => {
    const tab = await extension.tabs.get(msg.tabId);
    const original = new URL(msg.url);
    if (original.origin !== 'https://www.figma.com' || !/^\/(design|file)\/[\w-]+(?:\/|$)/.test(original.pathname) ||
        !tab.url || new URL(tab.url).origin !== original.origin || new URL(tab.url).pathname !== original.pathname)
      throw new Error('Вкладка открыла другой файл. Выберите файл ещё раз.');
    await extension.tabs.update(tab.id, { active: true });
    await extension.windows.update(tab.windowId, { focused: true });
    const nativePaste = extension.runtime.getManifest().permissions.includes('clipboardRead');
    const [execution] = await extension.scripting.executeScript({ target: { tabId: tab.id }, func: createTaskPage,
      args: [{ path: original.pathname, pageName: msg.pageName, layerName: msg.layerName, html: msg.html, copied: msg.copied, nativePaste }] });
    return execution?.result || { error: 'Проверьте доступ Figazu к вкладке Figma и результат переноса.' };
  })().then(reply, error => reply({ error: error.message }));
  return true;
});
