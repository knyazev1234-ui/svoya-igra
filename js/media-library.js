/* Своя Игра v25 — браузер медиатеки GitHub Pages */
const MEDIA_REPO_OWNER = 'knyazev1234-ui';
const MEDIA_REPO_NAME = 'svoya-igra';
const MEDIA_FOLDERS = { image: 'images', audio: 'audio', video: 'video' };
const MEDIA_EXTENSIONS = {
  image: /\.(png|jpe?g|gif|webp|svg|avif)$/i,
  audio: /\.(mp3|wav|ogg|m4a|aac|flac)$/i,
  video: /\.(mp4|webm|ogv|mov|m4v)$/i
};
const BUNDLED_MEDIA_FILES = [{"name":"1 (Усложненный).mp3","path":"media/audio/саундтрек/1 (Усложненный).mp3"},{"name":"1.mp3","path":"media/audio/саундтрек/1.mp3"},{"name":"2 (Усложненный).mp3","path":"media/audio/саундтрек/2 (Усложненный).mp3"},{"name":"2.mp3","path":"media/audio/саундтрек/2.mp3"},{"name":"3 (Усложненный).mp3","path":"media/audio/саундтрек/3 (Усложненный).mp3"},{"name":"3.mp3","path":"media/audio/саундтрек/3.mp3"},{"name":"4 (Усложненный).mp3","path":"media/audio/саундтрек/4 (Усложненный).mp3"},{"name":"4.mp3","path":"media/audio/саундтрек/4.mp3"},{"name":"5 (Усложненный).mp3","path":"media/audio/саундтрек/5 (Усложненный).mp3"},{"name":"5.mp3","path":"media/audio/саундтрек/5.mp3"},{"name":"6 (Усложненный).mp3","path":"media/audio/саундтрек/6 (Усложненный).mp3"},{"name":"6.mp3","path":"media/audio/саундтрек/6.mp3"},{"name":"7 (Усложненный).mp3","path":"media/audio/саундтрек/7 (Усложненный).mp3"},{"name":"7.mp3","path":"media/audio/саундтрек/7.mp3"},{"name":"8 (Усложненный).mp3","path":"media/audio/саундтрек/8 (Усложненный).mp3"},{"name":"8.mp3","path":"media/audio/саундтрек/8.mp3"},{"name":"9 (Усложненный).mp3","path":"media/audio/саундтрек/9 (Усложненный).mp3"},{"name":"9.mp3","path":"media/audio/саундтрек/9.mp3"},{"name":"100.jpeg","path":"media/images/Где логика/100.jpeg"},{"name":"200.jpeg","path":"media/images/Где логика/200.jpeg"},{"name":"300.jpeg","path":"media/images/Где логика/300.jpeg"},{"name":"400.jpeg","path":"media/images/Где логика/400.jpeg"},{"name":"500.jpeg","path":"media/images/Где логика/500.jpeg"},{"name":"600.jpeg","path":"media/images/Где логика/600.jpeg"},{"name":"700.jpeg","path":"media/images/Где логика/700.jpeg"},{"name":"800.jpeg","path":"media/images/Где логика/800.jpeg"},{"name":"900.jpeg","path":"media/images/Где логика/900.jpeg"},{"name":"1.mp3","path":"media/audio/Я где то это слышал/1.mp3"},{"name":"2.mp3","path":"media/audio/Я где то это слышал/2.mp3"},{"name":"3.mp3","path":"media/audio/Я где то это слышал/3.mp3"},{"name":"4.mp3","path":"media/audio/Я где то это слышал/4.mp3"},{"name":"5.mp3","path":"media/audio/Я где то это слышал/5.mp3"},{"name":"6.mp3","path":"media/audio/Я где то это слышал/6.mp3"},{"name":"7.mp3","path":"media/audio/Я где то это слышал/7.mp3"},{"name":"8.mp3","path":"media/audio/Я где то это слышал/8.mp3"},{"name":"9.mp3","path":"media/audio/Я где то это слышал/9.mp3"},{"name":"1.jpg","path":"media/images/Темная лошадка/1.jpg"},{"name":"1а.jpg","path":"media/images/Темная лошадка/1а.jpg"},{"name":"2.jpg","path":"media/images/Темная лошадка/2.jpg"},{"name":"2а.jpg","path":"media/images/Темная лошадка/2а.jpg"},{"name":"3.jpg","path":"media/images/Темная лошадка/3.jpg"},{"name":"3а.jpg","path":"media/images/Темная лошадка/3а.jpg"},{"name":"4.jpg","path":"media/images/Темная лошадка/4.jpg"},{"name":"4а.jpg","path":"media/images/Темная лошадка/4а.jpg"},{"name":"5.jpg","path":"media/images/Темная лошадка/5.jpg"},{"name":"5а.jpg","path":"media/images/Темная лошадка/5а.jpg"},{"name":"6.jpg","path":"media/images/Темная лошадка/6.jpg"},{"name":"6а.jpg","path":"media/images/Темная лошадка/6а.jpg"},{"name":"7.jpg","path":"media/images/Темная лошадка/7.jpg"},{"name":"7а.jpg","path":"media/images/Темная лошадка/7а.jpg"},{"name":"8.jpg","path":"media/images/Темная лошадка/8.jpg"},{"name":"8а.jpg","path":"media/images/Темная лошадка/8а.jpg"},{"name":"9.jpg","path":"media/images/Темная лошадка/9.jpg"},{"name":"9.а.jpg","path":"media/images/Темная лошадка/9.а.jpg"}];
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
  const requestedKind = mediaLibraryKind;
  const prefix = 'media/' + folder + '/';
  // Shipped media are available without depending on the GitHub API or a published test branch.
  const bundled = BUNDLED_MEDIA_FILES.filter(item => item.path.startsWith(prefix));
  let files = bundled;
  try {
    const api = `https://api.github.com/repos/${MEDIA_REPO_OWNER}/${MEDIA_REPO_NAME}/git/trees/main?recursive=1`;
    const response = await fetch(api, { headers: { Accept: 'application/vnd.github+json' } });
    if (response.ok) {
      const data = await response.json();
      const paths = new Map(bundled.map(file => [file.path, file]));
      for (const item of data.tree || []) {
        const name = item.path.split('/').pop();
        if (item.type === 'blob' && item.path.startsWith(prefix) && MEDIA_EXTENSIONS[requestedKind].test(name)) {
          if (!paths.has(item.path)) paths.set(item.path, { name, path: item.path,
            download_url: `https://raw.githubusercontent.com/${MEDIA_REPO_OWNER}/${MEDIA_REPO_NAME}/main/${item.path.split('/').map(encodeURIComponent).join('/')}` });
        }
      }
      files = [...paths.values()];
    }
  } catch (error) { /* local catalog remains usable offline */ }
  if (requestedKind !== mediaLibraryKind) return;
  mediaLibraryFiles = files.sort((a,b) => a.name.localeCompare(b.name, 'ru', {numeric:true}));
  status.textContent = files.length
    ? `Найдено файлов: ${files.length}. Нажмите «Использовать», чтобы добавить файл в текущий вопрос.`
    : `В media/${folder} пока нет подходящих файлов.`;
  renderMediaLibrary(mediaLibraryFiles);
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
    const url = file.download_url || file.path;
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
    name.textContent = mediaLibraryKind === 'audio' && file.path?.includes('/')
      ? file.path.replace(/^media\/audio\//, '') : file.name;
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
  renderMediaLibrary(mediaLibraryFiles.filter(file => (file.path || file.name).toLocaleLowerCase('ru').includes(q)));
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
