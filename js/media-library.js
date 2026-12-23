/* Своя Игра v25 — браузер медиатеки GitHub Pages */
const MEDIA_REPO_OWNER = 'knyazev1234-ui';
const MEDIA_REPO_NAME = 'svoya-igra';
const MEDIA_FOLDERS = { image: 'images', audio: 'audio', video: 'video' };
const MEDIA_EXTENSIONS = {
  image: /\\.(png|jpe?g|gif|webp|svg|avif)$/i,
  audio: /\\.(mp3|wav|ogg|m4a|aac|flac)$/i,
  video: /\\.(mp4|webm|ogv|mov|m4v)$/i
};
let mediaLibraryKind = 'image';
let mediaLibraryFiles = [];

function openMediaLibrary(kind) {
  const valid = Object.prototype.hasOwnProperty.call(MEDIA_FOLDERS, kind) ? kind : 'image';
  mediaLibraryKind = valid;
  const modal = document.getElementById('mediaLibraryModal');
  if (modal) modal.classList.add('active');
  const search = document.getElementById('mediaLibrarySearch');
  if (search) search.value = '';
  loadMediaLibrary(valid);
}

function closeMediaLibrary() {
  document.getElementById('mediaLibraryModal')?.classList.remove('active');
}

async function loadMediaLibrary(kind) {
  if (kind && MEDIA_FOLDERS[kind]) mediaLibraryKind = kind;
  const grid = document.getElementById('mediaLibraryGrid');
  const status = document.getElementById('mediaLibraryStatus');
  if (!grid || !status) return;
  grid.innerHTML = '';
  status.textContent = 'Получаю список файлов из GitHub…';
  document.querySelectorAll('[data-media-kind]').forEach(btn => {
    btn.classList.toggle('btn-gold', btn.dataset.mediaKind === mediaLibraryKind);
    btn.classList.toggle('btn-secondary', btn.dataset.mediaKind !== mediaLibraryKind);
  });
  const folder = MEDIA_FOLDERS[mediaLibraryKind];
  const api = `https://api.github.com/repos/${MEDIA_REPO_OWNER}/${MEDIA_REPO_NAME}/contents/media/${folder}?ref=main`;
  try {
    const response = await fetch(api, { headers: { Accept: 'application/vnd.github+json' } });
    if (response.status === 404) {
      mediaLibraryFiles = [];
      status.textContent = `Папка media/${folder} пока не найдена. Создайте её в GitHub и загрузите туда файлы.`;
      return;
    }
    if (!response.ok) throw new Error(`GitHub API: HTTP ${response.status}`);
    const data = await response.json();
    mediaLibraryFiles = Array.isArray(data)
      ? data.filter(item => item.type === 'file' && MEDIA_EXTENSIONS[mediaLibraryKind].test(item.name))
      : [];
    mediaLibraryFiles.sort((a,b) => a.name.localeCompare(b.name, 'ru'));
    status.textContent = mediaLibraryFiles.length
      ? `Найдено файлов: ${mediaLibraryFiles.length}. Нажмите «Использовать», чтобы добавить файл в текущий вопрос.`
      : `В media/${folder} пока нет подходящих файлов.`;
    renderMediaLibrary(mediaLibraryFiles);
  } catch (error) {
    status.textContent = `Не удалось загрузить список: ${error.message}. Проверьте подключение к интернету и доступность публичного GitHub API.`;
  }
}

function renderMediaLibrary(files) {
  const grid = document.getElementById('mediaLibraryGrid');
  if (!grid) return;
  grid.innerHTML = '';
  files.forEach(file => {
    const item = document.createElement('div');
    item.className = 'media-library-item';
    const preview = document.createElement('div');
    preview.className = 'media-library-preview';
    const url = file.download_url || `https://raw.githubusercontent.com/${MEDIA_REPO_OWNER}/${MEDIA_REPO_NAME}/main/${file.path}`;
    if (mediaLibraryKind === 'image') {
      const img = document.createElement('img');
      img.loading = 'lazy'; img.alt = file.name; img.src = url;
      preview.appendChild(img);
    } else if (mediaLibraryKind === 'audio') {
      const audio = document.createElement('audio');
      audio.controls = true; audio.preload = 'none'; audio.src = url;
      preview.appendChild(audio);
    } else {
      const video = document.createElement('video');
      video.controls = true; video.preload = 'metadata'; video.src = url;
      preview.appendChild(video);
    }
    const name = document.createElement('div');
    name.className = 'media-library-name';
    name.textContent = file.name;
    const select = document.createElement('button');
    select.className = 'btn-primary';
    select.textContent = 'Использовать';
    select.onclick = () => selectMediaLibraryFile(url);
    item.append(preview, name, select);
    grid.appendChild(item);
  });
}

function filterMediaLibrary(query) {
  const q = String(query || '').trim().toLocaleLowerCase('ru');
  renderMediaLibrary(mediaLibraryFiles.filter(file => file.name.toLocaleLowerCase('ru').includes(q)));
}

function selectMediaLibraryFile(url) {
  const fieldByKind = { image: 'edImageUrl', audio: 'edAudioUrl', video: 'edVideoUrl' };
  const fieldId = fieldByKind[mediaLibraryKind];
  const field = document.getElementById(fieldId);
  if (!field) return;
  field.value = url;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  if (typeof saveCurrentCardEdits === 'function') saveCurrentCardEdits();
  closeMediaLibrary();
}
