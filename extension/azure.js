(() => {
  const collection = new URL('/Datagile/', 'https://azure.da.lan');
  const inCollection = url => url.origin === collection.origin && !url.username && !url.password &&
    url.pathname.toLowerCase().startsWith(collection.pathname.toLowerCase());

  function currentTask() {
    const page = new URL(location.href);
    if (!inCollection(page)) return null;
    const edit = /\/_workitems\/edit\/(\d+)\/?$/i.exec(page.pathname);
    const board = /\/(?:_workitems|_boards|_backlogs)(?:\/|$)|\/web\/wi\.aspx$/i.test(page.pathname);
    const params = new URLSearchParams([...page.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
    const raw = edit?.[1] || (board && (params.get('workitem') || params.get('id')));
    const id = Number(raw);
    return /^\d+$/.test(raw) && Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  function displayName(identity) {
    const value = typeof identity === 'string' ? identity :
      [identity?.displayName, identity?.uniqueName].find(name => typeof name === 'string' && name.trim());
    return value ? value.replace(/\s+<[^<>]+>\s*$/, '').trim() : '';
  }

  async function readFields(id, url, requested) {
    if (!id || id !== currentTask() || location.href !== url) throw new Error('Откройте нужную задачу и снова нажмите Figazu.');
    const api = new URL('_apis/wit/workitems/' + id, collection);
    api.searchParams.set('fields', requested);
    api.searchParams.set('api-version', '5.0');
    const response = await fetch(api, figazuContent.readOptions());
    if (response.status === 403) throw new Error('Azure отказал в доступе к задаче.');
    if (response.status === 401 || response.headers.get('content-type')?.includes('text/html')) throw new Error('Войдите в Azure в этой вкладке и повторите.');
    if (!response.ok) throw new Error('Azure вернул HTTP ' + response.status + '.');
    const { id: received, fields } = await response.json();
    if (id !== received || !fields) throw new Error('Azure вернул неожиданные данные задачи.');
    if (id !== currentTask() || location.href !== url) throw new Error('Открыта другая задача. Снова нажмите Figazu.');
    return fields;
  }

  async function readAuthor(id, url) {
    const fields = await readFields(id, url, 'System.CreatedBy');
    return { author: displayName(fields['System.CreatedBy']) };
  }

  async function readTask(id, url) {
    const fields = await readFields(id, url, 'System.Title,System.Description,System.TeamProject,System.CreatedBy');
    const title = fields['System.Title'], html = fields['System.Description'] ?? '';
    if (typeof title !== 'string' || typeof html !== 'string') throw new Error('Azure вернул неожиданные данные задачи.');
    const project = fields['System.TeamProject'] || '';
    const author = displayName(fields['System.CreatedBy']);
    const content = await figazuContent.readContent(html, url, inCollection, collection);
    return { id, project, title, url, author, ...content };
  }

  globalThis.figazuAzure = {
    identify() {
      const id = currentTask();
      return id ? { kind: 'azure', id, url: location.href } : null;
    },
    readAuthor, readTask
  };
})();
