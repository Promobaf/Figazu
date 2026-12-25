const collection = 'https://azure.da.lan/Datagile/';

function taskPageName(item) {
  return item.id + ' - ' + item.title.trim();
}

function authorLabel(author) {
  return author ? 'Автор — ' + author : '';
}

function workItemApiUrl(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Некорректный номер задачи.');
  return collection + '_apis/wit/workitems/' + id + '?fields=System.Title,System.Description,System.TeamProject,System.CreatedBy&api-version=5.0';
}
