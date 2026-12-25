(() => {
  const { runtime } = globalThis.browser ?? globalThis.chrome;
  if (globalThis.figazuListening) return;
  runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== runtime.id) return;
    const source = globalThis.figazuAzure.identify() || globalThis.figazuConfluence?.identify();
    if (message.type === 'identify') {
      reply(source || null);
      return;
    }
    const preview = message.type === 'author' && source?.kind === 'azure';
    if (!preview && message.type !== 'export') return;
    if (!source || message.id !== source.id || message.url !== source.url || message.selection !== source.selection) {
      reply({ error: 'Страница или выделение изменились. Снова нажмите Figazu.' });
      return;
    }
    const azure = source.kind === 'azure';
    const read = preview ? globalThis.figazuAzure.readAuthor :
      azure ? globalThis.figazuAzure.readTask : globalThis.figazuConfluence.readPage;
    read(source.id, source.url).then(reply, error => {
      const connection = error instanceof TypeError || error.name === 'TimeoutError';
      reply({ error: azure && connection ? 'Не удалось прочитать задачу. Проверьте подключение к Azure и обновите вкладку.' : error.message });
    });
    return true;
  });
  globalThis.figazuListening = true;
})();
