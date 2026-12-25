// Shared by the Figma UI and the bookmark running inside the Azure task tab.
const format = 'azure-boards-figma/1';
// The bookmark uses the browser session. Only the plugin UI can supply an explicit login.
let azureSession = { authorization: '', rejected: false };
let onAzureLoginRequired = () => {};

function inCollection(url) {
  const base = new URL(collection);
  return !url.username && !url.password && url.origin === base.origin &&
    url.pathname.toLowerCase().startsWith(base.pathname.toLowerCase());
}

function taskIdentity(raw) {
  const number = typeof raw === 'string' && /^[#№]?\s*(\d+)$/.exec(raw.trim());
  let url;
  try { url = new URL(number ? collection + '_workitems/edit/' + number[1] : raw); }
  catch { throw new Error('Введите номер задачи Azure Boards или вставьте её ссылку.'); }
  if (!inCollection(url)) throw new Error('Выберите задачу из коллекции ' + collection);
  const edit = /\/_workitems\/edit\/(\d+)\/?$/i.exec(url.pathname);
  const board = /\/(?:_workitems|_boards|_backlogs)(?:\/|$)|\/web\/wi\.aspx$/i.test(url.pathname);
  const param = name => Array.from(url.searchParams).find(([key]) => key.toLowerCase() === name)?.[1];
  const rawId = edit ? edit[1] : board && (param('workitem') || param('id'));
  const id = Number(rawId);
  if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id < 1) throw new Error('Откройте конкретную задачу и скопируйте её ссылку.');
  return { id, key: collection.toLowerCase() + id, url: url.href, collection };
}

async function azureRequest(url, options = {}, expectJson = false) {
  if (!inCollection(new URL(url))) throw new Error('Ресурс вне коллекции Azure DevOps.');
  const session = azureSession;
  const authError = message => Object.assign(new Error(message), { code: 'AZURE_LOGIN' });
  if (session.rejected) {
    const message = 'Введите логин и пароль заново или выберите текущий вход.';
    onAzureLoginRequired(message, session.windowsOnly);
    throw authError(message);
  }
  const headers = new Headers(options.headers);
  if (session.authorization) headers.set('Authorization', session.authorization);
  const response = await fetch(url, { ...options, headers, credentials: session.authorization ? 'omit' : 'include', redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (session !== azureSession) throw new Error('Учётная запись изменилась. Повторите действие.');
  const contentType = response.headers.get('content-type') || '';
  if (response.status === 401 || (response.ok && expectJson && contentType.includes('text/html'))) {
    const manual = !!session.authorization;
    session.rejected = manual || session.rejected;
    session.authorization = '';
    const challenge = response.headers.get('WWW-Authenticate') || '';
    const windowsOnly = /\b(Negotiate|NTLM)\b/i.test(challenge) && !/\bBasic\b/i.test(challenge);
    session.windowsOnly = windowsOnly;
    const message = windowsOnly ? 'Azure требует вход Windows. Используйте текущий корпоративный вход.' :
      manual ? 'Azure не принял учётные данные. Проверьте логин, пароль и поддержку Basic на сервере.' : 'Azure запросил корпоративный вход.';
    onAzureLoginRequired(message, windowsOnly);
    throw authError(message);
  }
  if (!response.ok) throw new Error(response.status === 404 ? (options.method === 'POST' ? 'Проект Azure не найден.' : 'Задача или вложение не найдены.') :
    response.status === 403 ? 'Недостаточно прав для чтения этого ресурса в Azure.' : 'Сервер Azure вернул HTTP ' + response.status + '.');
  if (expectJson && !contentType.includes('application/json')) throw new Error('Azure вернул ответ в неожиданном формате.');
  return response;
}

const azureGet = url => azureRequest(url);
const azureJson = async (url, options) => (await azureRequest(url, options, true)).json();

async function readTask(raw) {
  const item = taskIdentity(raw);
  return taskFromResponse(item, await azureJson(workItemApiUrl(item.id)));
}

// Azure returns either an identity object or a legacy "Name <account>" string.
function authorName(identity) {
  const value = typeof identity === 'string' ? identity :
    [identity?.displayName, identity?.uniqueName].find(name => typeof name === 'string' && name.trim());
  return value ? value.replace(/\s+<[^<>]+>\s*$/, '').trim() : '';
}

function taskFromResponse(item, data) {
  if (data.id !== item.id) throw new Error('Номер задачи в ответе Azure не совпал с запрошенным.');
  if (typeof data.fields?.['System.Title'] !== 'string') throw new Error('Azure вернул ответ без названия задачи.');
  const description = data.fields['System.Description'] ?? '';
  if (typeof description !== 'string') throw new Error('Некорректный формат описания задачи.');
  const project = data.fields['System.TeamProject'];
  if (typeof project === 'string' && project) item.url = collection + encodeURIComponent(project) + '/_workitems/edit/' + item.id;
  return { ...item, title: data.fields['System.Title'], author: authorName(data.fields['System.CreatedBy']), description };
}

function linkTarget(raw, item, allowMail = false) {
  if (!raw || !raw.trim()) return '';
  try {
    const url = new URL(raw, /^_apis\//i.test(raw) ? item.collection : item.url);
    if (url.username || url.password) return '';
    return ['http:', 'https:'].includes(url.protocol) || (allowMail && url.protocol === 'mailto:') ? url.href : '';
  } catch { return ''; }
}
