(() => {
  const meta = key => document.querySelector('meta[name="ajs-' + key + '"]')?.content.trim();
  const bodySelector = '#main-content.wiki-content, #main-content .wiki-content, [data-testid="page-content"] .ak-renderer-document, main .ak-renderer-document, #content .ak-renderer-document, [data-testid="renderer"] .ak-renderer-document';

  function pageInfo() {
    const url = new URL(location.href);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    const modern = /^(.*?)\/spaces\/([^/]+)\/pages\/(\d+)(?:\/[^/]*)?\/?$/i.exec(url.pathname);
    const legacy = /^(.*?)\/pages\/viewpage\.action$/i.exec(url.pathname);
    const display = /^(.*?)\/display\/([^/]+)\/.+/i.exec(url.pathname);
    if (!modern && !legacy && !display) return null;
    const isCloud = url.hostname.endsWith('.atlassian.net');
    const knownSite = isCloud || meta('page-id') || /confluence/i.test(document.querySelector('meta[name="application-name"]')?.content || '') ||
      document.querySelector('#main-content.wiki-content,.ak-renderer-document');
    if (!knownSite || (meta('content-type') && meta('content-type') !== 'page')) return null;
    const id = modern?.[3] || (legacy && url.searchParams.get('pageId')) || meta('page-id');
    if (!/^\d+$/.test(id)) return null;
    let body = document.querySelector(bodySelector);
    if (!body) {
      const renderers = [...document.querySelectorAll('.ak-renderer-document')].filter(el =>
        !el.closest('aside, [role="dialog"], [data-testid*="comment"]'));
      if (renderers.length === 1) body = renderers[0];
    }
    if (!body && !isCloud) body = document.getElementById('main-content');
    const title = meta('page-title') || document.querySelector('#title-text, [data-testid="title-text"], main h1')?.textContent.trim() ||
      document.title.replace(/\s+[-–|]\s+Confluence\s*$/i, '').trim();
    const space = meta('space-name') || meta('space-key') || modern?.[2] || display?.[2] || '';
    return { id, url: url.href, title, space, body, prefix: (modern || legacy || display)[1], isCloud };
  }

  function selectedRange(body) {
    const selection = window.getSelection();
    if (!body || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    return body.contains(range.startContainer) && body.contains(range.endContainer) ? range : null;
  }

  function selectedBody(range, body) {
    let content = range.cloneContents();
    let ancestor = range.commonAncestorContainer;
    if (ancestor.nodeType === Node.TEXT_NODE) ancestor = ancestor.parentElement;
    while (ancestor && ancestor !== body) {
      const wrapper = ancestor.cloneNode(false);
      wrapper.append(content);
      content = wrapper;
      ancestor = ancestor.parentElement;
    }
    const root = document.createDocumentFragment();
    root.append(content);
    // cloneContents drops earlier siblings, including the items that set the current number.
    const selectedLists = [...body.querySelectorAll('ol')].filter(list => range.intersectsNode(list));
    root.querySelectorAll('ol').forEach((copy, index) => {
      const original = selectedLists[index];
      if (!original) return;
      const numbers = figazuContent.listNumbers(original);
      const first = [...numbers.keys()].find(item => range.intersectsNode(item));
      if (first) copy.start = numbers.get(first);
    });
    return root;
  }

  function identify() {
    const page = pageInfo();
    if (!page) return null;
    return { kind: 'confluence', id: page.id, url: page.url, title: page.title, selection: Boolean(selectedRange(page.body)) };
  }

  async function readPage(id, url) {
    const page = pageInfo();
    if (!page || page.id !== id || page.url !== url) throw new Error('Откройте нужную страницу Confluence и снова нажмите Figazu.');
    let { title, space, body } = page;
    if (body) {
      const range = selectedRange(body);
      if (range) body = selectedBody(range, body);
    } else {
      // Some Confluence themes render the document outside the standard page container.
      const endpoint = page.isCloud ? '/wiki/api/v2/pages/' + id + '?body-format=view' :
        page.prefix + '/rest/api/content/' + id + '?expand=body.view,space';
      let response;
      try { response = await fetch(endpoint, figazuContent.readOptions()); }
      catch { throw new Error('Не удалось связаться с Confluence. Обновите вкладку и повторите копирование.'); }
      if (!response.ok || !response.headers.get('content-type')?.includes('json'))
        throw new Error('Не удалось прочитать страницу Confluence. Проверьте, что страница открыта для просмотра.');
      const data = await response.json();
      if (String(data.id) !== id || typeof data.body?.view?.value !== 'string') throw new Error('Confluence не вернул текст страницы.');
      body = data.body.view.value;
      title = data.title || title;
      space = data.space?.name || space;
    }
    const content = await figazuContent.readContent(body, url, image => image.origin === location.origin);
    return { kind: 'confluence', id, title: title || 'Страница ' + id, project: space, url, ...content };
  }

  globalThis.figazuConfluence = { identify, readPage };
})();
