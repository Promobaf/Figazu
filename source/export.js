async function exportOpenTask() {
  try {
    const item = await readTask(location.href);
    const content = document.createElement('template');
    content.innerHTML = item.description;
    const images = {};
    const urls = new Set(Array.from(content.content.querySelectorAll('img[src]'),
      node => linkTarget(node.getAttribute('src'), item)).filter(Boolean));
    for (const url of urls) {
      try {
        const blob = await (await azureGet(url)).blob();
        images[url] = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        });
      } catch { /* Keep the original hyperlink if the image cannot be read. */ }
    }
    const file = new Blob([JSON.stringify({ format, url: item.url, title: item.title, author: item.author, description: item.description, images })],
      { type: 'application/json' });
    const handle = URL.createObjectURL(file);
    const download = document.createElement('a');
    download.href = handle;
    download.download = 'Azure-' + item.id + '.azure-task.json';
    document.body.appendChild(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(handle), 60000);
  } catch (error) { alert('Перенос в Figma: ' + error.message); }
}
