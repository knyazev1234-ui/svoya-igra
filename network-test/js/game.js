
let state = {
  meta: safeJsonParse('svoya_network_test_v4_meta', DEFAULT_GAME_META),
  teams: safeJsonParse('svoya_network_test_v4_teams', DEFAULT_TEAMS),
  topics: safeJsonParse('svoya_network_test_v4_topics', null) || FULL_TOPICS_DATA.map(t => ({
    ...t,
    questions: t.questions.map(q => ({
      ...q,
      options: q.options ? [...q.options] : undefined,
      matching: q.matching ? JSON.parse(JSON.stringify(q.matching)) : undefined,
      subtopics: q.subtopics ? q.subtopics.map(s => ({ ...s, options: s.options ? [...s.options] : [], matching: s.matching ? JSON.parse(JSON.stringify(s.matching)) : undefined })) : undefined
    }))
  }))
};


 // Update only the approved soundtrack category, preserving existing play flags.
try {
  const key = 'svoya_network_test_v4_soundtrack_20261227_v1';
  const template = FULL_TOPICS_DATA.find(t => t.title === 'Саундтрек');
  const topic = state.topics.find(t => String(t?.title || '').trim().toLowerCase() === 'саундтрек');
  if (!localStorage.getItem(key) && template && Array.isArray(topic?.questions)) {
    const updated = {...topic, sub: template.sub, questions: template.questions.map(cell => {
      const old = topic.questions.find(q => Number(q?.points) === cell.points);
      const next = JSON.parse(JSON.stringify(cell));
      for (const card of next.subtopics) {
        const previous = old?.subtopics?.find(s => String(s?.name || '').toLowerCase().replace(/ё/g,'е') === card.name.toLowerCase());
        card.played = Boolean(previous ? previous.played : old?.played);
      }
      next.played = Boolean(old?.played) || next.subtopics.every(s => s.played);
      return next;
    })};
    const nextTopics = state.topics.map(t => t === topic ? updated : t);
    if (localStorage.getItem('svoya_network_test_v4_topics')) {
      const backup = key + '_backup';
      if (!localStorage.getItem(backup)) {
        try { localStorage.setItem(backup, JSON.stringify(topic)); } catch (e) { console.warn(e); }
      }
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(nextTopics));
    }
    state.topics = nextTopics;
    localStorage.setItem(key, '1');
  }
} catch (e) { console.warn('Саундтрек: ошибка обновления', e); }

// Adjust the saved soundtrack point values without replacing questions or play flags.
try {
  const key = 'svoya_network_test_v4_soundtrack_multiplier_15_v1';
  const topic = state.topics.find(t => String(t?.title || '').trim().toLowerCase() === 'саундтрек');
  if (!localStorage.getItem(key) && Array.isArray(topic?.questions)) {
    let changed = false;
    for (const cell of topic.questions) {
      const base = Number(cell?.points);
      if (!Number.isFinite(base) || base <= 0 || !Array.isArray(cell?.subtopics)) continue;
      for (const card of cell.subtopics) {
        if (String(card?.name || '').trim().toLowerCase().replace(/ё/g, 'е') !== 'усложненный') continue;
        const points = base * 1.5;
        if (card.points !== points) {
          card.points = points;
          changed = true;
        }
      }
    }
    if (changed && localStorage.getItem('svoya_network_test_v4_topics')) {
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(key, '1');
  }
} catch (e) { console.warn('Саундтрек: ошибка обновления стоимости', e); }


// Migrate legacy local questions only once. Never replace custom media or text.
const mediaMigrationKey = 'svoya_network_test_v4_media_migration_20261223';
try {
  if (!localStorage.getItem(mediaMigrationKey) && Array.isArray(state.topics)) {
    const saved = localStorage.getItem('svoya_network_test_v4_topics');
    if (saved) {
      localStorage.setItem('svoya_network_test_v4_topics_before_media_restore', saved);
      for (const topic of state.topics) {
        const template = FULL_TOPICS_DATA.find(t => t.title === topic.title);
        if (!template || !Array.isArray(topic.questions)) continue;
        for (const question of topic.questions) {
          const defaults = template.questions.find(q => q.points === question.points);
          if (!defaults) continue;
          if (topic.title === 'Где логика?' && !question.image) {
            question.image = defaults.image;
          }
        }
      }
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(mediaMigrationKey, '1');
  }
} catch (error) { console.warn('Медиа: не удалось сохранить миграцию', error); }

// Repair older local saves whose custom category title lacked the hyphen.
// Earlier migration markers could be present even when no audio questions were updated.
// The owner supplied these nine exact cards; replace just this category's cards once.
const heardMoviesMigrationKey = 'svoya_network_test_v4_heard_movies_20261224';
const heardFlatMigrationKey = 'svoya_network_test_v4_heard_no_subtopics_20261224';
const heardRepairMigrationKey = 'svoya_network_test_v4_heard_verified_cards_20261224_v2';
try {
  if (!localStorage.getItem(heardRepairMigrationKey) && Array.isArray(state.topics)) {
    const savedTopics = localStorage.getItem('svoya_network_test_v4_topics');
    const normalizeTitle = title => String(title || '').trim().toLowerCase().replace(/ё/g, 'е')
      .replace(/[-‐‑‒–—\s]+/g, ' ');
    const title = normalizeTitle('Я где-то это слышал');
    const template = FULL_TOPICS_DATA.find(t => normalizeTitle(t.title) === title);
    const topic = state.topics.find(t => t && normalizeTitle(t.title) === title);
    if (template && topic && Array.isArray(topic.questions)) {
      if (savedTopics) {
        const updatedTopic = {
          ...topic,
          questions: template.questions.map(defaults => {
            const previous = topic.questions.find(q => Number(q?.points) === defaults.points);
            const ordinary = Array.isArray(previous?.subtopics)
              ? previous.subtopics.find(s => s && String(s.name || '').trim().toLowerCase() === 'обычный')
              : null;
            return { ...JSON.parse(JSON.stringify(defaults)), played: Boolean(previous?.played || ordinary?.played) };
          })
        };
        const nextTopics = state.topics.map(t => t === topic ? updatedTopic : t);
        if (JSON.stringify(topic.questions) !== JSON.stringify(updatedTopic.questions)) {
          state.topics = nextTopics;
          localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(nextTopics));
          // Save the repaired game first; a full recovery copy must not consume its storage quota.
          try {
            const backupKey = 'svoya_network_test_v4_heard_before_verified_cards_20261224';
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, JSON.stringify(topic));
          } catch (error) { console.warn('Я где-то это слышал: не удалось сохранить резервную копию', error); }
        }
      }
      localStorage.setItem(heardMoviesMigrationKey, '1');
      localStorage.setItem(heardFlatMigrationKey, '1');
      localStorage.setItem(heardRepairMigrationKey, '1');
    }
  }
} catch (error) { console.warn('Я где-то это слышал: не удалось обновить девять аудиовопросов', error); }

// Replace the obsolete cinema text with the nine approved picture puzzles, once.
const logicPicturesMigrationKey = 'svoya_network_test_v4_logic_pictures_20261225';
try {
  if (!localStorage.getItem(logicPicturesMigrationKey) && Array.isArray(state.topics)) {
    const normalizeLogicTitle = title => String(title || '').toLowerCase().replace(/ё/g, 'е')
      .replace(/[^а-яa-z0-9]+/g, '');
    const template = FULL_TOPICS_DATA.find(t => normalizeLogicTitle(t.title) === 'гделогика');
    const topic = state.topics.find(t => t && normalizeLogicTitle(t.title) === 'гделогика');
    if (template && topic && Array.isArray(topic.questions)) {
      const saved = localStorage.getItem('svoya_network_test_v4_topics');
      if (saved) {
        const updatedTopic = {
          ...topic,
          sub: template.sub,
          questions: template.questions.map(defaults => ({
            ...JSON.parse(JSON.stringify(defaults)),
            played: Boolean(topic.questions.find(q => Number(q?.points) === defaults.points)?.played)
          }))
        };
        if (JSON.stringify(topic) !== JSON.stringify(updatedTopic)) {
          const nextTopics = state.topics.map(t => t === topic ? updatedTopic : t);
          localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(nextTopics));
          state.topics = nextTopics;
          try {
            const backupKey = 'svoya_network_test_v4_logic_before_pictures_20261225';
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, JSON.stringify(topic));
          } catch (error) { console.warn('Где логика: не удалось сохранить резервную копию', error); }
        }
      }
      localStorage.setItem(logicPicturesMigrationKey, '1');
    }
  }
} catch (error) { console.warn('Где логика: не удалось обновить вопросы', error); }

// Refresh the nine visual questions once, including saves with the old reversed pairs.
const horsePairsKey = 'svoya_network_test_v4_horse_pairs_v2_20261227';
try {
  if (!localStorage.getItem(horsePairsKey) && Array.isArray(state.topics)) {
    const isHorse = t => String(t?.title || '').toLowerCase().replace(/ё/g, 'е')
      .replace(/[^а-я]+/g, '') === 'темнаялошадка';
    const template = FULL_TOPICS_DATA.find(isHorse);
    const topic = state.topics.find(isHorse);
    if (template?.questions.length === 9 && template.questions.every(q => q.answerImage?.includes('horse-pairs-2')) &&
        Array.isArray(topic?.questions)) {
      if (localStorage.getItem('svoya_network_test_v4_topics')) {
        const questions = topic.questions.map(old => {
          // Preserve the character attached to an older 500/600/700 slot before reordering.
          const imageKey = value => String(value || '').split('?')[0];
          const previousImages = [imageKey(old?.image), imageKey(old?.answerImage)].filter(Boolean);
          const legacyPoints = ({500: 700, 600: 500, 700: 600})[Number(old?.points)] ?? Number(old?.points);
          const card = template.questions.find(q => previousImages.includes(imageKey(q.image)) ||
            previousImages.includes(imageKey(q.answerImage))) || template.questions.find(q => q.points === legacyPoints);
          if (!card || old.subtopics?.length || old.kind) return old;
          return { ...old, q: card.q, a: card.a, options: [...card.options], correctIdx: card.correctIdx,
            image: card.image, answerImage: card.answerImage, maskImage: '' };
        });
        const updated = { ...topic, sub: template.sub, questions };
        state.topics = state.topics.map(t => t === topic ? updated : t);
        localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
        try {
          const key = 'svoya_network_test_v4_horse_before_pairs_v2';
          if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(topic));
        } catch (e) { console.warn('Темная лошадка: резервная копия не сохранена', e); }
      }
      localStorage.setItem(horsePairsKey, '1');
    }
  }
} catch (e) { console.warn('Темная лошадка: ошибка сохранения вопросов', e); }

function isHorsePhotoTopic(topic) {
  return String(topic?.title || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-я]+/g, '') === 'темнаялошадка';
}

// The photo pairs may already have been installed on this device.
try {
  const key = 'svoya_network_test_v4_horse_prompt_20261227';
  const topic = state.topics.find(isHorsePhotoTopic);
  const template = FULL_TOPICS_DATA.find(isHorsePhotoTopic);
  if (topic && template && !localStorage.getItem(key) && template.questions.every(c => c.q === 'Кто изображён на картинке?')) {
    for (const card of topic.questions) {
      if (!card?.kind && !card?.subtopics?.length && template.questions.some(c => c.points === Number(card?.points))) {
        card.q = 'Кто изображён на картинке?';
      }
    }
    if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Темная лошадка: не удалось сохранить формулировку', error); }

// Migrate the approved Science questions without replacing custom editor content.
const scienceMigrationKey = 'svoya_network_test_v4_science_migration_20261224';
try {
  if (!localStorage.getItem(scienceMigrationKey) && typeof migrateScienceQuestions === 'function') {
    const savedTopics = localStorage.getItem('svoya_network_test_v4_topics');
    if (savedTopics && migrateScienceQuestions(state.topics)) {
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(scienceMigrationKey, '1');
  }
} catch (error) { console.warn('Наука: не удалось сохранить миграцию', error); }

// Update the approved difficulty balance and the ALF photo pair without resetting progress.
try {
  const key = 'svoya_network_test_v4_science_balance_alf_20261227_v1';
  if (!localStorage.getItem(key) && Array.isArray(state.topics)) {
    const science = state.topics.find(t => t?.title === 'Наука');
    const templateScience = FULL_TOPICS_DATA.find(t => t.title === 'Наука');
    const previousCards = [
      [
        100,
        "География",
        "Какая планета Солнечной системы является самой большой?",
        "Юпитер — крупнейшая планета Солнечной системы: его диаметр примерно в 11 раз больше земного.",
        2,
        [
          "1) Земля",
          "2) Марс",
          "3) Юпитер",
          "4) Сатурн"
        ]
      ],
      [
        100,
        "Физика",
        "В каких единицах в системе СИ измеряется сила электрического тока?",
        "Ампер (А). Сила тока 1 А соответствует прохождению заряда 1 Кл за 1 секунду.",
        3,
        [
          "1) Вольт (В)",
          "2) Ом (Ом)",
          "3) Ватт (Вт)",
          "4) Ампер (А)"
        ]
      ],
      [
        200,
        "Физика",
        "Кто сформулировал три основных закона классической механики?",
        "Исаак Ньютон. Три закона движения сформулированы в «Математических началах натуральной философии» (1687).",
        2,
        [
          "1) Альберт Эйнштейн",
          "2) Галилео Галилей",
          "3) Исаак Ньютон",
          "4) Никола Тесла"
        ]
      ],
      [
        300,
        "Математика",
        "Сколько диагоналей у правильного шестиугольника?",
        "9. Формула числа диагоналей n(n − 3)/2: 6 × (6 − 3)/2 = 9. Стороны не считаются диагоналями.",
        2,
        [
          "1) 6",
          "2) 12",
          "3) 9",
          "4) 15"
        ]
      ],
      [
        300,
        "История",
        "В каком году состоялся первый полёт человека в космос (Юрий Гагарин)?",
        "12 апреля 1961 года. Юрий Гагарин совершил первый в истории пилотируемый космический полёт на корабле «Восток-1».",
        0,
        [
          "1) 1961 год",
          "2) 1957 год",
          "3) 1969 год",
          "4) 1965 год"
        ]
      ],
      [
        400,
        "Математика",
        "Сколько граней у правильного додекаэдра?",
        "12 граней. Каждая грань правильного додекаэдра — правильный пятиугольник; всего у него 30 рёбер и 20 вершин.",
        2,
        [
          "1) 8",
          "2) 20",
          "3) 12",
          "4) 10"
        ]
      ],
      [
        400,
        "История",
        "Какое чудо света Древнего мира единственное сохранилось до наших дней?",
        "Пирамида Хеопса в Гизе — единственное из семи античных чудес света, сохранившееся до наших дней.",
        1,
        [
          "1) Висячие сады Семирамиды",
          "2) Пирамида Хеопса в Гизе",
          "3) Колосс Родосский",
          "4) Александрийский маяк"
        ]
      ],
      [
        500,
        "Литература",
        "Кто автор цикла романов «Песнь льда и огня» («Игра престолов»)?",
        "Джордж Р. Р. Мартин. «Игра престолов» — первый роман цикла «Песнь льда и огня».",
        1,
        [
          "1) Анджей Сапковский",
          "2) Джордж Р. Р. Мартин",
          "3) Джо Аберкромби",
          "4) Брендон Сандерсон"
        ]
      ],
      [
        600,
        "Химия",
        "Какой химический элемент назван в честь Солнца (Гелиоса)?",
        "Гелий (He). Его название происходит от греческого слова «гелиос» — Солнце. Элемент впервые обнаружили в солнечном спектре в 1868 году.",
        1,
        [
          "1) Селен (Se)",
          "2) Гелий (He)",
          "3) Титан (Ti)",
          "4) Уран (U)"
        ]
      ],
      [
        600,
        "Литература",
        "Название какого романа происходит от температуры, при которой, по утверждению его автора, воспламеняется бумага?",
        "«451 градус по Фаренгейту» — роман Рэя Брэдбери. Это примерно 233 °C; фактическая температура воспламенения бумаги зависит от условий и её состава.",
        0,
        [
          "1) «451 градус по Фаренгейту»",
          "2) «1984»",
          "3) «О дивный новый мир»",
          "4) «Заводной апельсин»"
        ]
      ],
      [
        600,
        "История",
        "Кто был первым императором Всероссийским?",
        "Пётр I Великий. В 1721 году после окончания Северной войны он принял титул императора Всероссийского.",
        3,
        [
          "1) Иван IV Грозный",
          "2) Александр I",
          "3) Николай I",
          "4) Пётр I"
        ]
      ],
      [
        700,
        "Химия",
        "Какие две кислоты входят в состав царской водки?",
        "Соляная (HCl) и азотная (HNO₃) кислоты. Смесь известна способностью растворять золото.",
        3,
        [
          "1) Серная и соляная",
          "2) Азотная и серная",
          "3) Уксусная и фосфорная",
          "4) Соляная и азотная"
        ]
      ],
      [
        700,
        "Физика",
        "Какая скорость называется первой космической для Земли?",
        "Около 7,9 км/с. Это скорость круговой орбиты у поверхности Земли в идеализированном случае без атмосферы: v = √(GM/R).",
        0,
        [
          "1) 7,9 км/с",
          "2) 11,2 км/с",
          "3) 16,7 км/с",
          "4) 1,5 км/с"
        ]
      ],
      [
        800,
        "История",
        "В каком году пал Константинополь, что ознаменовало конец Византийской империи?",
        "1453 год. 29 мая Константинополь был взят османскими войсками султана Мехмеда II, что положило конец Византийской империи.",
        2,
        [
          "1) 1204 год",
          "2) 1492 год",
          "3) 1453 год",
          "4) 1380 год"
        ]
      ],
      [
        900,
        "Химия",
        "Как называется явление существования одного химического элемента в виде нескольких различных простых веществ?",
        "Аллотропия. Например, алмаз и графит состоят из углерода, но имеют разное строение и свойства.",
        2,
        [
          "1) Изомерия",
          "2) Изотопия",
          "3) Аллотропия",
          "4) Полимеризация"
        ]
      ],
      [
        900,
        "Литература",
        "Название какого литературного жанра произошло от названия книги Томаса Мора, опубликованной в 1516 году?",
        "Утопия. Книга Томаса Мора «Утопия» (1516) описывает вымышленное общество и дала название жанру произведений об идеальном общественном устройстве.",
        3,
        [
          "1) Антиутопия",
          "2) Сатира",
          "3) Аллегория",
          "4) Утопия"
        ]
      ]
    ];
    let changed = false;
    for (const [points, name, oldQ, oldA, oldCorrect, oldOptions] of previousCards) {
      const current = science?.questions?.find(q => Number(q?.points) === points)?.subtopics?.find(s => s?.name === name);
      const next = templateScience?.questions?.find(q => q.points === points)?.subtopics?.find(s => s.name === name);
      if (!current || !next || current.q !== oldQ || current.a !== oldA ||
          current.correctIdx !== oldCorrect || JSON.stringify(current.options) !== JSON.stringify(oldOptions) ||
          current.image || current.audio || current.video || current.answerImage || current.maskImage) continue;
      Object.assign(current, { q: next.q, a: next.a, options: [...next.options], correctIdx: next.correctIdx });
      changed = true;
    }
    const horse = state.topics.find(isHorsePhotoTopic);
    const nextHorse = FULL_TOPICS_DATA.find(isHorsePhotoTopic)?.questions.find(q => /\/6\.webp(?:\?|$)/i.test(String(q.image || '')));
    const currentHorse = horse?.questions?.find(q => String(q?.a || '').includes('Сальвадор Дали') ||
      /\/6\.jpg(?:\?|$)/i.test(String(q?.image || '')));
    if (currentHorse && nextHorse && !currentHorse.kind && !currentHorse.subtopics?.length &&
        (String(currentHorse.a || '').includes('Сальвадор Дали') ||
         /\/6\.jpg(?:\?|$)/i.test(String(currentHorse.image || '')))) {
      Object.assign(currentHorse, {
        q: nextHorse.q, a: nextHorse.a, options: [...nextHorse.options], correctIdx: nextHorse.correctIdx,
        image: nextHorse.image, answerImage: nextHorse.answerImage, maskImage: ''
      });
      changed = true;
    }
    if (changed && localStorage.getItem('svoya_network_test_v4_topics')) {
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Наука и Темная лошадка: не удалось обновить вопросы', error); }

// Reorder the three photo cards by character identity, keeping their saved play flags.
try {
  const key = 'svoya_network_test_v4_horse_reorder_20261227_v1';
  if (!localStorage.getItem(key) && Array.isArray(state.topics)) {
    const topic = state.topics.find(isHorsePhotoTopic);
    const template = FULL_TOPICS_DATA.find(isHorsePhotoTopic);
    const slots = [500, 600, 700];
    const imageKey = value => String(value || '').split('?')[0];
    const candidates = topic?.questions?.filter(q => slots.includes(Number(q?.points)));
    const desired = template?.questions?.filter(q => slots.includes(q.points));
    if (candidates?.length === 3 && desired?.length === 3) {
      const pairs = desired.map(next => {
        const matches = candidates.filter(old => !old.kind && !old.subtopics?.length &&
          (imageKey(old.image) === imageKey(next.image) || imageKey(old.answerImage) === imageKey(next.answerImage)));
        return [next.points, matches.length === 1 ? matches[0] : null];
      });
      if (pairs.every(([, card]) => card) && new Set(pairs.map(([, card]) => card)).size === 3) {
        const byPoints = new Map(pairs);
        if (pairs.some(([points, card]) => Number(card.points) !== points)) {
          topic.questions = topic.questions.map(card => byPoints.has(Number(card?.points))
            ? { ...byPoints.get(Number(card.points)), points: Number(card.points) } : card);
          if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
        }
      }
    }
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Темная лошадка: не удалось изменить порядок вопросов', error); }



// Add the approved Memology category once to an existing saved game.
// Append it, preserving custom categories, questions, scores and existing topic indices.
const memologyMigrationKey = 'svoya_network_test_v4_memology_migration_20261224';
try {
  if (!localStorage.getItem(memologyMigrationKey) && Array.isArray(state.topics)) {
    const savedTopics = localStorage.getItem('svoya_network_test_v4_topics');
    const template = FULL_TOPICS_DATA.find(t => t.title === 'Мемология');
    if (template && !state.topics.some(t => t && String(t.title).trim().toLowerCase() === 'мемология')) {
      state.topics.push(JSON.parse(JSON.stringify(template)));
      if (savedTopics) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(memologyMigrationKey, '1');
  }
} catch (error) { console.warn('Мемология: не удалось сохранить миграцию', error); }

// Replace the untouched original 800-point Memology question in existing saves.
const memology67MigrationKey = 'svoya_network_test_v4_memology_67_migration_20261224';
try {
  if (!localStorage.getItem(memology67MigrationKey) && Array.isArray(state.topics)) {
    const savedTopics = localStorage.getItem('svoya_network_test_v4_topics');
    const topic = state.topics.find(t => t && t.title === 'Мемология');
    const cell = topic?.questions?.find(q => q && q.points === 800);
    const card = cell?.subtopics?.find(s => s && s.name === 'Зумерские мемы');
    const defaults = FULL_TOPICS_DATA.find(t => t.title === 'Мемология')?.questions.find(q => q.points === 800)?.subtopics.find(s => s.name === 'Зумерские мемы');
    if (card && defaults && card.q === "Что попросил назвать стример, в ответ на что прозвучало легендарное «Данил Колбасенко»?" &&
        card.a === "Игровой ID. Вместо него прозвучало имя «Данил Колбасенко»." && card.correctIdx === 1 &&
        JSON.stringify(card.options) === JSON.stringify(["1) Никнейм в Telegram","2) Игровой ID","3) Название команды","4) Имя пользователя в Steam"]) &&
        !card.image && !card.audio && !card.video && !card.answerImage && !card.maskImage) {
      card.q = defaults.q;
      card.options = [...defaults.options];
      card.correctIdx = defaults.correctIdx;
      card.a = defaults.a;
      if (savedTopics) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(memology67MigrationKey, '1');
  }
} catch (error) { console.warn('Мемология: не удалось обновить вопрос 800', error); }

// Update only the old-memes question for 600 points, preserving play and score state.
try {
  const key = 'svoya_network_test_v4_memology_old600_20261227_v1';
  if (!localStorage.getItem(key) && Array.isArray(state.topics)) {
    const topic = state.topics.find(t => t?.title === 'Мемология');
    const card = topic?.questions?.find(q => Number(q?.points) === 600)?.subtopics?.find(s => s?.name === 'Старые мемы');
    const template = FULL_TOPICS_DATA.find(t => t.title === 'Мемология')?.questions.find(q => q.points === 600)?.subtopics.find(s => s.name === 'Старые мемы');
    if (card && template && card.q === "Какое блюдо описал герой знаменитого ролика словами «с капусткой, но не красный»?" &&
        card.a === "Борщ. Никита Литвинков описывал школьный обед в ролике 2008 года." && card.correctIdx === 3 &&
        JSON.stringify(card.options) === JSON.stringify(["1) Рассольник","2) Щи","3) Харчо","4) Борщ"]) &&
        (!card.image || String(card.image).split('?')[0] === "media/images/memology/nikita.png") &&
        !card.audio && !card.video && !card.answerImage && !card.maskImage) {
      Object.assign(card, { q: template.q, a: template.a, options: [...template.options],
        correctIdx: template.correctIdx, image: template.image });
      if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Мемология: не удалось обновить вопрос 600', error); }

// Update the recently published Leeroy Jenkins card to Press F in saved games.
try {
  const key = 'svoya_network_test_v4_memology_old600_pressf_20261227_v2';
  if (!localStorage.getItem(key) && Array.isArray(state.topics)) {
    const topic = state.topics.find(t => t?.title === 'Мемология');
    const card = topic?.questions?.find(q => Number(q?.points) === 600)?.subtopics?.find(s => s?.name === 'Старые мемы');
    const template = FULL_TOPICS_DATA.find(t => t.title === 'Мемология')?.questions.find(q => q.points === 600)?.subtopics.find(s => s.name === 'Старые мемы');
    if (card && template && card.q === "Из какой компьютерной игры появился мем «Лирой Дженкинс», в котором игрок сорвал тщательно обсуждавшуюся группой тактику?" &&
        card.a === "World of Warcraft. В вирусном ролике 2005 года персонаж Лирой Дженкинс врывается в бой раньше остальных, срывая запланированную тактику группы." && card.correctIdx === 2 &&
        JSON.stringify(card.options) === JSON.stringify(["1) Lineage II","2) Guild Wars","3) World of Warcraft","4) EverQuest II"]) &&
        !card.image && !card.audio && !card.video && !card.answerImage && !card.maskImage) {
      Object.assign(card, { q: template.q, a: template.a, options: [...template.options], correctIdx: template.correctIdx });
      if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Мемология: не удалось установить вопрос Press F', error); }



// Fix the Fish image extension in existing Memology saves, without resetting
// question content, scores, cards or a user-supplied different image.
try {
  const card = state.topics?.find(t => t?.title === 'Мемология')?.questions
    ?.find(q => Number(q?.points) === 300)?.subtopics?.find(s => s?.name === 'Старые мемы');
  const value = typeof card?.image === 'string' ? card.image.trim() : '';
  let obsolete = /^(?:\.\/)?media\/images\/memology\/fish\.jpg(?:[?#].*)?$/i.test(value);
  if (!obsolete && value) {
    try {
      const url = new URL(value);
      const path = decodeURIComponent(url.pathname);
      if (['github.com', 'www.github.com', 'raw.githubusercontent.com'].includes(url.hostname)) {
        obsolete = /^\/knyazev1234-ui\/svoya-igra\/(?:blob\/|raw\/)?main\/(?:network-test\/)?media\/images\/memology\/fish\.jpg$/i.test(path);
      } else if (url.hostname === 'knyazev1234-ui.github.io') {
        obsolete = /^\/svoya-igra\/(?:network-test\/)?media\/images\/memology\/fish\.jpg$/i.test(path);
      }
    } catch {}
  }
  if (card && obsolete) {
    card.image = 'media/images/memology/fish.png';
    if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
  }
} catch (error) { console.warn('Мемология: не удалось исправить ссылку Fish', error); }

// Remove retired categories from saved games and keep rent attached to its original topic.
function migrateRetiredTopic(title, migrationKey) {
  try {
    if (!localStorage.getItem(migrationKey) && Array.isArray(state.topics)) {
      const oldTopics = state.topics;
      const indexMap = new Map();
      const nextTopics = [];
      oldTopics.forEach((topic, index) => {
        if (topic && String(topic.title).trim().toLowerCase().replace(/ё/g, 'е') === title) return;
        indexMap.set(index, nextTopics.length);
        nextTopics.push(topic);
      });
      if (nextTopics.length !== oldTopics.length) {
        // cards.js loads after game.js, so migrate its persisted rent before initialization.
        const rentKey = 'svoya_network_test_v4_active_rent';
        const previousRentRaw = localStorage.getItem(rentKey);
        const rent = safeJsonParse(rentKey, null);
        const validRent = rent && Number.isInteger(rent.topicIdx) &&
          rent.topicIdx >= 0 && rent.topicIdx < oldTopics.length;
        const nextRent = validRent
          ? (indexMap.has(rent.topicIdx) ? { ...rent, topicIdx: indexMap.get(rent.topicIdx) } : null)
          : rent;
        const changedRent = validRent && (nextRent === null || nextRent.topicIdx !== rent.topicIdx);
        if (changedRent) localStorage.setItem(rentKey, JSON.stringify(nextRent));
        try {
          localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(nextTopics));
        } catch (error) {
          if (changedRent) {
            if (previousRentRaw === null) localStorage.removeItem(rentKey);
            else localStorage.setItem(rentKey, previousRentRaw);
          }
          throw error;
        }
        state.topics = nextTopics;
      }
      localStorage.setItem(migrationKey, '1');
    }
  } catch (error) { console.warn('Не удалось удалить устаревшую тему', error); }
}

migrateRetiredTopic('битва полов', 'svoya_network_test_v4_remove_gender_topic_20261224');
migrateRetiredTopic('с днем рождения меня!', 'svoya_network_test_v4_remove_birthday_topic_20261224');

// Import the eight matching rounds and final challenge from the original VBA game.
const heavyChoiceMigrationKey = 'svoya_network_test_v4_heavy_choice_vba_20261224';
try {
  if (!localStorage.getItem(heavyChoiceMigrationKey) && Array.isArray(state.topics)) {
    const title = 'тяжелый выбор';
    const norm = value => String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
    const template = FULL_TOPICS_DATA.find(t => norm(t.title) === title);
    const index = state.topics.findIndex(t => t && norm(t.title) === title);
    if (template && (index < 0 || !state.topics[index].questions?.some(q => q.kind === 'matching'))) {
      const updated = JSON.parse(JSON.stringify(template));
      if (index >= 0) {
        const previous = state.topics[index];
        updated.title = previous.title;
        updated.questions.forEach(q => {
          q.played = Boolean(previous.questions?.find(old => old.points === q.points)?.played);
        });
        state.topics[index] = updated;
      } else {
        state.topics.push(updated);
      }
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(heavyChoiceMigrationKey, '1');
  }
} catch (error) { console.warn('Тяжёлый выбор: не удалось обновить вопросы', error); }

// Replace only the original 900-point challenge in existing games, preserving custom cards.
const heavyChoice900MigrationKey = 'svoya_network_test_v4_heavy_choice_900_matching_20261224';
try {
  if (!localStorage.getItem(heavyChoice900MigrationKey) && Array.isArray(state.topics)) {
    const norm = value => String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
    const topic = state.topics.find(t => t && norm(t.title) === 'тяжелый выбор');
    const template = FULL_TOPICS_DATA.find(t => norm(t.title) === 'тяжелый выбор');
    const index = topic?.questions?.findIndex(q => q.points === 900) ?? -1;
    const old = index >= 0 ? topic.questions[index] : null;
    const replacement = template?.questions.find(q => q.points === 900);
    if (replacement && old?.kind === 'challenge' && old.q === 'Вызов: Do Ya Wanna Taste It' &&
        old.a === 'Кто лучше повторит танец из «Миротворца», тот и победил. Ведущий определяет победителя и начисляет очки вручную.' &&
        !old.image && !old.audio && !old.video && !old.answerImage && !old.answerAudio &&
        !old.answerVideo && !old.subtopics?.length && !old.options?.length) {
      const updatedTopic = {
        ...topic,
        sub: topic.sub === '4 пары • финальный вызов' ? template.sub : topic.sub,
        questions: topic.questions.map((q, i) => i === index
          ? { ...JSON.parse(JSON.stringify(replacement)), played: Boolean(q.played) }
          : q)
      };
      const nextTopics = state.topics.map(t => t === topic ? updatedTopic : t);
      localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(nextTopics));
      state.topics = nextTopics;
    }
    localStorage.setItem(heavyChoice900MigrationKey, '1');
  }
} catch (error) { console.warn('Тяжёлый выбор: не удалось обновить вопрос за 900', error); }

// Update the 900-point matching round to Greek and Roman gods.
try {
  const key = 'svoya_network_test_v4_heavy_choice_900_gods_20261227_v1';
  if (!localStorage.getItem(key) && Array.isArray(state.topics)) {
    const norm = title => String(title || '').trim().toLowerCase().replace(/ё/g, 'е');
    const topic = state.topics.find(t => norm(t?.title) === 'тяжелый выбор');
    const card = topic?.questions?.find(q => Number(q?.points) === 900);
    const template = FULL_TOPICS_DATA.find(t => norm(t.title) === 'тяжелый выбор')?.questions.find(q => q.points === 900);
    if (card && template && card.kind === 'matching' && card.q === "Соотнесите современные африканские страны с названиями, которые их территории носили в XX веке." &&
        card.a === "Буркина-Фасо — Верхняя Вольта\nЗимбабве — Южная Родезия\nБенин — Дагомея\nЗамбия — Северная Родезия" &&
        JSON.stringify(card.matching) === JSON.stringify({"choices":["Северная Родезия","Верхняя Вольта","Южная Родезия","Дагомея"],"rows":[{"label":"Буркина-Фасо","correctIndex":1,"image":""},{"label":"Зимбабве","correctIndex":2,"image":""},{"label":"Бенин","correctIndex":3,"image":""},{"label":"Замбия","correctIndex":0,"image":""}],"initial":[0,1,2,3]}) &&
        !card.image && !card.audio && !card.video && !card.answerImage && !card.maskImage) {
      Object.assign(card, { q: template.q, matching: JSON.parse(JSON.stringify(template.matching)), a: template.a });
      if (localStorage.getItem('svoya_network_test_v4_topics')) localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
    }
    localStorage.setItem(key, '1');
  }
} catch (error) { console.warn('Тяжёлый выбор: не удалось установить вопрос о богах', error); }


if (!Array.isArray(state.teams) || state.teams.length === 0) {
  state.teams = DEFAULT_TEAMS.map(t => ({ ...t }));
} else if (state.teams.length > MAX_TEAMS) {
  try {
    localStorage.setItem('svoya_network_test_v4_teams_before_limit_10', JSON.stringify(state.teams));
  } catch (error) { console.warn('Не удалось сохранить прежний состав команд', error); }
  state.teams = state.teams.slice(0, MAX_TEAMS);
}

if (state.meta?.subtitle === 'Интерактивная викторина с подтемами на табло или внутри карточки • До 12 команд') {
  state.meta.subtitle = DEFAULT_GAME_META.subtitle;
}
if (initializeChallenges()) {
  // Preserve older custom challenge cards in the new catalog, and save the original questions.
  try {
    localStorage.setItem('svoya_network_test_v4_meta', JSON.stringify(state.meta));
    localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
  } catch (error) { console.warn('Вызовы: не удалось сохранить миграцию', error); }
}

let currentCell = null;
let activeModalCard = null;
let lastClosedQuestion = null;
let matchingSubmissionBusy = false;
let optionsUsedInCurrentQuestion = false;
let manualVerdictTeamIdx = null;
let edTopicIdx = 0;
let edQuestionIdx = 0;
let edSubtopicIdx = 0;
let saveStateTimer = null;
let qrRenderTimer = null;

function getSelectedQuestionCard() {
  if (!currentCell) return null;
  const q = state.topics[currentCell.tIdx]?.questions[currentCell.qIdx];
  if (!q) return null;
  const challenge = getAssignedChallenge(q, currentCell.subIdx);
  if (challenge) return challenge;
  if (hasSubtopics(q)) return Number.isInteger(currentCell.subIdx) ? q.subtopics[currentCell.subIdx] || null : null;
  return q;
}

function isMatchingCard(card) {
  return card?.kind === 'matching' &&
    Array.isArray(card.matching?.rows) && card.matching.rows.length === 4 &&
    Array.isArray(card.matching?.choices) && card.matching.choices.length === 4;
}

function isChallengeCard(card) {
  return card?.kind === 'challenge';
}

function matchingAnswerText(card) {
  return card.matching.rows.map((row, i) =>
    (row.label || ('№' + (i + 1))) + ' — ' + (card.matching.choices[row.correctIndex] ?? 'Не задано')
  ).join('\n');
}

function isQuestionReadyForBuzz() {
  const card = getSelectedQuestionCard();
  return Boolean(card && !isChallengeCard(card));
}

function getCurrentQuestionMetaLabel() {
  if (!currentCell) return '';
  const topic = state.topics[currentCell.tIdx];
  if (!topic) return '';
  const qObj = topic.questions[currentCell.qIdx];
  if (!qObj) return '';
  if (hasSubtopics(qObj) && typeof currentCell.subIdx === 'number' && qObj.subtopics[currentCell.subIdx]) {
    return `${topic.title} • ${qObj.subtopics[currentCell.subIdx].name} (${getQuestionPoints(qObj, currentCell.subIdx)})`;
  }
  return `${topic.title} (${getQuestionPoints(qObj)})`;
}

function initGameHeaderMeta() {
  const titleInp = document.getElementById('gameTitleInput');
  const subInp = document.getElementById('gameSubtitleInput');
  if (titleInp && state.meta && typeof state.meta.title === 'string') {
    titleInp.value = state.meta.title;
    document.title = state.meta.title || 'Своя Игра';
  }
  if (subInp && state.meta && typeof state.meta.subtitle === 'string') {
    subInp.value = state.meta.subtitle;
  }
}

function updateGameHeaderMeta() {
  const titleVal = document.getElementById('gameTitleInput')?.value ?? '';
  const subVal = document.getElementById('gameSubtitleInput')?.value ?? '';
  state.meta = { ...state.meta, title: titleVal, subtitle: subVal };
  document.title = titleVal.trim() || 'Своя Игра';
  saveState();
}

function toggleHeaderControls() {
  const panel = document.getElementById('headerControlsPanel');
  const btn = document.getElementById('btnToggleControls');
  if (!panel || !btn) return;
  const isCollapsed = panel.classList.toggle('collapsed');
  btn.textContent = isCollapsed ? '⚙️ Меню ◀' : '⚙️ Скрыть ▶';
}

function flushSaveState() {
  try {
    localStorage.setItem('svoya_network_test_v4_meta', JSON.stringify(state.meta));
    localStorage.setItem('svoya_network_test_v4_teams', JSON.stringify(state.teams));
    localStorage.setItem('svoya_network_test_v4_topics', JSON.stringify(state.topics));
  } catch (e) {}
}

function saveState(immediate = false) {
  if (immediate) {
    if (saveStateTimer) {
      clearTimeout(saveStateTimer);
      saveStateTimer = null;
    }
    flushSaveState();
    return;
  }
  if (saveStateTimer) clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    saveStateTimer = null;
    flushSaveState();
  }, 150);
}

function hasSubtopics(qObj) {
  return Array.isArray(qObj.subtopics) && qObj.subtopics.length > 0;
}

function getActiveCardData(qObj, subIdx) {
  if (hasSubtopics(qObj)) {
    const safeIdx = Math.min(Math.max(0, subIdx || 0), qObj.subtopics.length - 1);
    return qObj.subtopics[safeIdx];
  }
  return qObj;
}

function getQuestionPoints(qObj, subIdx = null) {
  const card = hasSubtopics(qObj) && typeof subIdx === 'number'
    ? getActiveCardData(qObj, subIdx)
    : qObj;
  const points = card.points == null || card.points === "" ? NaN : Number(card.points);
  return Number.isFinite(points) && points >= 0 ? points : (Number(qObj.points) || 0);
}

function isLightColor(hex) {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.45;
}

function darkenHex(hex, factor = 0.62) {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return '#1c2541';
  const r = Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(1, 3), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(3, 5), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(5, 7), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function applyCustomCardStyle(card, team) {
  if (team.color && /^#[0-9a-fA-F]{6}$/.test(team.color)) {
    const dark = darkenHex(team.color, 0.58);
    card.style.background = `linear-gradient(135deg, ${team.color}, ${dark})`;
    card.style.color = isLightColor(team.color) ? '#111111' : '#ffffff';
  }
}

function changeTeamColor(idx, newColor) {
  if (!state.teams[idx]) return;
  state.teams[idx].color = newColor;
  saveState(true);
  syncTeamsRosterToPeers();
  const cards = document.querySelectorAll('#scoreboard .team-card');
  if (cards[idx]) {
    applyCustomCardStyle(cards[idx], state.teams[idx]);
  }
}

function makeTeamSlot(idx) {
  const preset = TEAM_PRESETS[idx % TEAM_PRESETS.length];
  return {
    id: idx,
    name: preset.name,
    score: 0,
    colorClass: preset.colorClass,
    color: preset.color
  };
}

function setTeamCount(rawCount) {
  const parsed = parseInt(rawCount, 10);
  if (isNaN(parsed)) return;
  const count = Math.min(MAX_TEAMS, Math.max(1, parsed));

  if (count > state.teams.length) {
    for (let i = state.teams.length; i < count; i++) {
      state.teams.push(makeTeamSlot(i));
    }
  } else if (count < state.teams.length) {
    state.teams = state.teams.slice(0, count);
  }
  state.teams.forEach((t, idx) => { t.id = idx; });
  saveState(true);
  syncTeamsRosterToPeers();
  renderScoreboard();
  if (document.getElementById('qrBuzzerModal')?.classList.contains('active')) {
    renderQrBuzzerModal();
  }
}

function addTeam() {
  if (state.teams.length >= MAX_TEAMS) return;
  state.teams.push(makeTeamSlot(state.teams.length));
  saveState(true);
  syncTeamsRosterToPeers();
  renderScoreboard();
  if (document.getElementById('qrBuzzerModal')?.classList.contains('active')) {
    renderQrBuzzerModal();
  }
}

function renderTeamCountControls() {
  const pillsWrap = document.getElementById('teamCountPills');
  if (!pillsWrap) return;

  const currentCount = state.teams.length;
  const frag = document.createDocumentFragment();

  for (let n = 1; n <= MAX_TEAMS; n++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `team-count-btn ${currentCount === n ? 'active' : ''}`;
    btn.textContent = String(n);
    btn.onclick = () => setTeamCount(n);
    frag.appendChild(btn);
  }
  pillsWrap.replaceChildren(frag);
}

function renderScoreboard() {
  renderTeamCountControls();
  const container = document.getElementById('scoreboard');
  const frag = document.createDocumentFragment();

  state.teams.slice(0, MAX_TEAMS).forEach((team, idx) => {
    const preset = TEAM_PRESETS[idx % TEAM_PRESETS.length];
    const currentColor = team.color || (preset ? preset.color : '#263359');
    const card = document.createElement('div');
    card.className = `team-card ${team.colorClass || ''}`;
    applyCustomCardStyle(card, { ...team, color: currentColor });

    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'team-color-picker';
    picker.value = currentColor;
    picker.title = 'Выбрать цвет команды';
    picker.onchange = (e) => changeTeamColor(idx, e.target.value);

    ensureTeamCardFields(team);

    const nameInp = document.createElement('input');
    nameInp.className = 'team-name';
    nameInp.value = team.name;
    nameInp.onchange = (e) => renameTeam(idx, e.target.value);

    const cardCost = getNextCardCost(team);
    const takeCardBtn = document.createElement('button');
    takeCardBtn.type = 'button';
    takeCardBtn.className = 'btn-take-card';
    takeCardBtn.textContent = cardCost === 0
      ? '🃏 Взять карточку (Бесплатно)'
      : `🃏 Взять карточку (-${cardCost})`;
    takeCardBtn.onclick = () => drawCardForTeam(idx);

    const statusesDiv = document.createElement('div');
    statusesDiv.className = 'team-statuses';
    if (team.jailTurns > 0) {
      const sp = document.createElement('span');
      sp.className = 'team-status-pill jail';
      sp.textContent = `🔒 Тюрьма: ${team.jailTurns} х.`;
      statusesDiv.appendChild(sp);
    }
    if (team.immunityActive) {
      const sp = document.createElement('span');
      sp.className = 'team-status-pill immunity';
      sp.textContent = '🛡 Иммунитет';
      statusesDiv.appendChild(sp);
    }
    if (activeRent && activeRent.ownerIdx === idx) {
      const tTitle = state.topics[activeRent.topicIdx]?.title || 'Тема';
      const sp = document.createElement('span');
      sp.className = 'team-status-pill rent';
      sp.textContent = `🏠 Аренда: ${tTitle}`;
      statusesDiv.appendChild(sp);
    }
    if (team.nextCardCostMult === 3) {
      const sp = document.createElement('span');
      sp.className = 'team-status-pill triple';
      sp.textContent = '⚠️ След. карта ×3';
      statusesDiv.appendChild(sp);
    }
    if (team.freeCardAvailable) {
      const sp = document.createElement('span');
      sp.className = 'team-status-pill free';
      sp.textContent = '🎁 Бесплатная карта';
      statusesDiv.appendChild(sp);
    }

    const scoreDiv = document.createElement('div');
    scoreDiv.className = 'team-score';
    scoreDiv.textContent = String(team.score);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'team-actions';

    const minusBtn = document.createElement('button');
    minusBtn.textContent = '-100';
    minusBtn.onclick = () => changeScore(idx, -100);

    const plusBtn = document.createElement('button');
    plusBtn.textContent = '+100';
    plusBtn.onclick = () => changeScore(idx, 100);

    actionsDiv.append(minusBtn, plusBtn);

    const invDiv = document.createElement('div');
    invDiv.className = 'team-inventory';
    (team.cards || []).forEach((cObj, cIdx) => {
      const cBtn = document.createElement('button');
      cBtn.type = 'button';
      cBtn.className = 'inv-card-btn';
      cBtn.textContent = cObj.shortTitle || cObj.title;
      cBtn.title = cObj.desc;
      cBtn.onclick = () => useInventoryCard(idx, cIdx);
      invDiv.appendChild(cBtn);
    });

    card.append(picker, nameInp, takeCardBtn, statusesDiv, scoreDiv, actionsDiv, invDiv);
    frag.appendChild(card);
  });

  container.replaceChildren(frag);
  highlightFirstTeamCard();
}

function updateTeamScoreDom(idx, score) {
  const cards = document.querySelectorAll('#scoreboard .team-card');
  if (cards[idx]) {
    const scoreEl = cards[idx].querySelector('.team-score');
    if (scoreEl) scoreEl.textContent = String(score);
  }
}

function renderBoard() {
  const table = document.getElementById('boardTable');
  const tbody = document.createElement('tbody');

  state.topics.forEach((topic, tIdx) => {
    const tr = document.createElement('tr');
    const tdTopic = document.createElement('td');
    tdTopic.className = 'topic-cell';
    tdTopic.textContent = topic.title;

    const subSpan = document.createElement('span');
    subSpan.className = 'topic-sub';
    subSpan.textContent = topic.sub || '';
    tdTopic.appendChild(subSpan);
    tr.appendChild(tdTopic);

    topic.questions.forEach((qObj, qIdx) => {
      const td = document.createElement('td');

      if (hasSubtopics(qObj) && qObj.subtopicDisplay === 'board') {
        const allSubsPlayed = qObj.subtopics.every(s => Boolean(s.played));
        if (allSubsPlayed && !qObj.played) qObj.played = true;
        const box = document.createElement('div');
        box.className = `board-sub-cell ${qObj.played || allSubsPlayed ? 'played' : ''}`;
        const rentOwner = activeRent && activeRent.topicIdx === tIdx ? state.teams[activeRent.ownerIdx] : null;
        if (rentOwner?.color) {
          const rgb = rentOwner.color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
          if (rgb) box.style.setProperty('--rent-team-rgb', rgb.slice(1).map(v => parseInt(v, 16)).join(','));
        }

        qObj.subtopics.forEach((subItem, sIdx) => {
          const partBtn = document.createElement('button');
          partBtn.type = 'button';
          partBtn.className = `board-split-part ${subItem.played ? 'played' : ''}`;
          if (rentOwner?.color) {
            partBtn.style.background = `linear-gradient(135deg, ${rentOwner.color}66, ${rentOwner.color}33)`;
            partBtn.style.borderColor = rentOwner.color;
          }
          const subLabel = subItem.name || `Подт. ${sIdx + 1}`;
          partBtn.title = `${getQuestionPoints(qObj, sIdx)} — ${subLabel}`;

          const ptsSpan = document.createElement('span');
          ptsSpan.className = 'board-split-pts';
          ptsSpan.textContent = String(getQuestionPoints(qObj, sIdx));

          const lblSpan = document.createElement('span');
          lblSpan.className = 'board-split-label';
          lblSpan.textContent = subLabel;

          partBtn.append(ptsSpan, lblSpan);
          partBtn.onclick = (e) => {
            e.stopPropagation();
            openQuestionModal(tIdx, qIdx, sIdx);
          };
          box.appendChild(partBtn);
        });

        td.appendChild(box);
      } else {
        const btn = document.createElement('button');
        btn.className = `q-btn ${qObj.played ? 'played' : ''}`;
        btn.textContent = String(qObj.points);
        const rentOwner = activeRent && activeRent.topicIdx === tIdx ? state.teams[activeRent.ownerIdx] : null;
        if (rentOwner?.color) {
          btn.style.background = `linear-gradient(135deg, ${rentOwner.color}66, ${rentOwner.color}33)`;
          btn.style.borderColor = rentOwner.color;
          btn.style.boxShadow = `inset 0 0 0 1px ${rentOwner.color}55`;
        }

        if (hasSubtopics(qObj)) {
          const badge = document.createElement('span');
          badge.className = 'q-sub-badge';
          badge.textContent = `${qObj.subtopics.length} подт.`;
          btn.appendChild(badge);
        }

        btn.onclick = () => {
          const initialSubIdx = hasSubtopics(qObj) ? null : 0;
          openQuestionModal(tIdx, qIdx, initialSubIdx);
        };
        td.appendChild(btn);
      }

      tr.appendChild(td);
    });

    tbody.appendChild(tr);
  });

  table.replaceChildren(tbody);
  updateUndoQuestionButton();
}

function renameTeam(idx, newName) {
  state.teams[idx].name = newName;
  saveState(true);
  syncTeamsRosterToPeers();
}

function changeScore(idx, delta) {
  if (!state.teams[idx]) return;
  if (typeof applyScoreDeltaWithRules === 'function') {
    applyScoreDeltaWithRules(idx, delta);
  } else {
    state.teams[idx].score += delta;
    saveState();
    updateTeamScoreDom(idx, state.teams[idx].score);
  }
}

function getActiveAnsweringTeamIdx() {
  if (isMatchingCard(getSelectedQuestionCard())) {
    const wrong = new Set(Array.isArray(buzzerState?.wrongTeams) ? buzzerState.wrongTeams : []);
    const first = buzzerState?.presses?.find(p => state.teams[p.teamIdx] && !wrong.has(p.teamIdx));
    if (first) return first.teamIdx;
    if (Number.isInteger(manualVerdictTeamIdx) && state.teams[manualVerdictTeamIdx] && !wrong.has(manualVerdictTeamIdx)) return manualVerdictTeamIdx;
    const eligible = state.teams.findIndex((_, idx) => !wrong.has(idx));
    return eligible < 0 ? null : eligible;
  }
  if (buzzerState && buzzerState.presses && buzzerState.presses.length > 0) {
    return buzzerState.presses[0].teamIdx;
  }
  if (typeof manualVerdictTeamIdx === 'number' && state.teams[manualVerdictTeamIdx]) {
    return manualVerdictTeamIdx;
  }
  const wrongSet = new Set(Array.isArray(buzzerState?.wrongTeams) ? buzzerState.wrongTeams : []);
  const firstEligible = state.teams.findIndex((_, idx) => !wrongSet.has(idx));
  if (firstEligible !== -1) return firstEligible;
  return state.teams.length > 0 ? 0 : null;
}

function onManualVerdictTeamChange(val) {
  const parsed = parseInt(val, 10);
  manualVerdictTeamIdx = isNaN(parsed) ? null : parsed;
  updateVerdictPanelUI();
}

function updateVerdictPanelUI() {
  const panel = document.getElementById('mVerdictPanel');
  if (!panel || !currentCell) return;
  const selectedCard = getSelectedQuestionCard();
  const isMatching = isMatchingCard(selectedCard);
  const isChallenge = isChallengeCard(selectedCard);
  panel.style.display = isChallenge ? 'none' : '';
  const verdictButtons = document.getElementById('mVerdictButtons');
  if (verdictButtons) verdictButtons.style.display = isMatching ? 'none' : '';
  if (isChallenge) return;

  const qObj = state.topics[currentCell.tIdx].questions[currentCell.qIdx];
  const basePts = getQuestionPoints(qObj, currentCell.subIdx);
  const winPts = optionsUsedInCurrentQuestion ? Math.round(basePts / 2) : basePts;
  const losePts = basePts;

  const statusEl = document.getElementById('mFirstTeamStatus');
  const selectEl = document.getElementById('mVerdictTeamSelect');
  const btnOk = document.getElementById('btnVerdictCorrect');
  const btnBad = document.getElementById('btnVerdictWrong');

  const hasBuzzerWinner = buzzerState && buzzerState.presses && buzzerState.presses.length > 0;
  const wrongList = Array.isArray(buzzerState?.wrongTeams) ? buzzerState.wrongTeams : [];
  const activeIdx = getActiveAnsweringTeamIdx();

  if (selectEl) {
    selectEl.innerHTML = '';
    state.teams.forEach((t, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = wrongList.includes(idx) ? `${t.name} (ошибка)` : t.name;
      if (idx === activeIdx) opt.selected = true;
      if (isMatching && wrongList.includes(idx)) opt.disabled = true;
      selectEl.appendChild(opt);
    });
  }

  const activeTeam = activeIdx !== null ? state.teams[activeIdx] : null;
  const teamLabel = activeTeam ? activeTeam.name : 'Команда';

  if (statusEl) {
    if (hasBuzzerWinner) {
      const first = buzzerState.presses[0];
      const who = first.playerName ? `${first.teamName} (${first.playerName})` : first.teamName;
      const placeLabel = first.order > 1 ? `Отвечает (нажала #${first.order})` : 'Первой нажала';
      const queueTail = buzzerState.presses.length > 1
        ? ` <span style="color:var(--text-muted); font-size:0.82rem;">• Далее в очереди: ${buzzerState.presses.slice(1).map(p => p.teamName).join(' → ')}</span>`
        : '';
      statusEl.innerHTML = `🏆 ${placeLabel}: <span style="color:#06d6a0;">${escapeBuzzerText(who)}</span>` +
        (optionsUsedInCurrentQuestion ? ` <span style="color:#ffd166; font-size:0.82rem;">(с вариантами — ½ очков)</span>` : '') +
        queueTail;
    } else if (wrongList.length > 0) {
      statusEl.innerHTML = `⏳ Ожидание нажатия от остальных команд...` +
        (optionsUsedInCurrentQuestion ? ` <span style="color:#ffd166; font-size:0.82rem;">(с вариантами — ½ очков)</span>` : '');
    } else {
      statusEl.innerHTML = `⏳ Ожидание нажатия кнопки командой...` +
        (optionsUsedInCurrentQuestion ? ` <span style="color:#ffd166; font-size:0.82rem;">(с вариантами — ½ очков)</span>` : '');
    }
  }

  if (btnOk) {
    btnOk.textContent = `✅ Верно: ${teamLabel} (+${winPts})`;
    btnOk.disabled = !activeTeam;
  }
  if (btnBad) {
    btnBad.textContent = `❌ Неверно: ${teamLabel} (-${losePts})`;
    btnBad.disabled = !activeTeam;
  }
  if (isMatching) syncMatchingControls();
}

function advanceQueueAfterWrongAnswer(wrongTeamIdx) {
  if (!buzzerState) return;
  if (!Array.isArray(buzzerState.wrongTeams)) buzzerState.wrongTeams = [];
  if (!buzzerState.wrongTeams.includes(wrongTeamIdx)) {
    buzzerState.wrongTeams.push(wrongTeamIdx);
  }
  if (Array.isArray(buzzerState.presses)) {
    buzzerState.presses = buzzerState.presses.filter(p => p.teamIdx !== wrongTeamIdx);
  }
  manualVerdictTeamIdx = null;
  saveBuzzerState(true);
}

function judgeCurrentTeamAnswer(isCorrect) {
  if (!currentCell) return;
  const selectedCard = getSelectedQuestionCard();
  if (isChallengeCard(selectedCard) || (isMatchingCard(selectedCard) && answerShown)) return;
  const activeIdx = getActiveAnsweringTeamIdx();
  if (activeIdx === null || !state.teams[activeIdx]) return;

  const qObj = state.topics[currentCell.tIdx].questions[currentCell.qIdx];
  const basePts = getQuestionPoints(qObj, currentCell.subIdx);
  const winPts = optionsUsedInCurrentQuestion ? Math.round(basePts / 2) : basePts;
  const delta = isCorrect ? winPts : -basePts;
  const teamName = state.teams[activeIdx].name;

  const qTopicIdx = currentCell.tIdx;
  const isRentedByOther = activeRent && activeRent.topicIdx === qTopicIdx && activeRent.ownerIdx !== activeIdx;
  if (isRentedByOther) {
    const half = Math.round(delta / 2);
    if (isCorrect) {
      applyScoreDeltaWithRules(activeIdx, half);
      applyScoreDeltaWithRules(activeRent.ownerIdx, half, { ignoreJailHalf: true });
    } else {
      applyScoreDeltaWithRules(activeIdx, half);
    }
  } else {
    applyScoreDeltaWithRules(activeIdx, delta);
  }

  const fbEl = document.getElementById('mFeedback');
  if (isCorrect) {
    if (fbEl) {
      fbEl.textContent = `✅ Верно! Команда «${teamName}» получает +${winPts} очков` +
        (optionsUsedInCurrentQuestion ? ' (половина за подсказку с вариантами)!' : '!');
      fbEl.className = 'feedback-banner feedback-ok';
      fbEl.style.display = 'block';
    }
    revealAnswer();
  } else {
    advanceQueueAfterWrongAnswer(activeIdx);
    const nextIdx = buzzerState.presses.length > 0 ? buzzerState.presses[0].teamIdx : null;
    const nextTeamName = (nextIdx !== null && state.teams[nextIdx]) ? state.teams[nextIdx].name : null;

    if (fbEl) {
      fbEl.textContent = nextTeamName
        ? `❌ Неверно! У команды «${teamName}» списано ${basePts} очков. Следующей отвечает команда «${nextTeamName}»!`
        : `❌ Неверно! У команды «${teamName}» списано ${basePts} очков. Очередь пуста — другие команды могут нажать кнопку!`;
      fbEl.className = 'feedback-banner feedback-bad';
      fbEl.style.display = 'block';
    }
  }
}

function matchingInitialValue(card, index) {
  const initial = card.matching.initial?.[index];
  return Number.isInteger(initial) && initial >= 0 && initial < card.matching.choices.length
    ? String(initial) : '';
}

function renderMatchingQuestion(card, container) {
  const list = document.createElement('div');
  list.className = 'matching-list';
  card.matching.rows.forEach((row, i) => {
    const line = document.createElement('div');
    line.className = 'matching-row';
    const label = document.createElement('label');
    label.className = 'matching-prompt';
    label.htmlFor = 'matchSelect' + i;
    const num = document.createElement('span');
    num.className = 'matching-index';
    num.textContent = String(i + 1);
    label.appendChild(num);
    if (row.image) {
      const img = document.createElement('img');
      img.className = 'matching-image';
      img.src = row.image;
      img.alt = row.label || ('Изображение ' + (i + 1));
      label.appendChild(img);
    }
    const caption = document.createElement('span');
    caption.textContent = row.label || ('№' + (i + 1));
    label.appendChild(caption);
    const select = document.createElement('select');
    select.className = 'form-control matching-select';
    select.id = 'matchSelect' + i;
    select.dataset.matchRow = String(i);
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Выберите ответ';
    select.appendChild(placeholder);
    card.matching.choices.forEach((choice, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = choice;
      select.appendChild(opt);
    });
    select.value = matchingInitialValue(card, i);
    select.onchange = syncMatchingControls;
    line.append(label, select);
    list.appendChild(line);
  });
  const button = document.createElement('button');
  button.id = 'btnCheckMatching';
  button.className = 'btn-primary matching-check';
  button.type = 'button';
  button.textContent = 'Дать ответ';
  button.onclick = event => { if (!event || event.detail < 2) submitMatchingAnswer(); };
  container.append(list, button);
  syncMatchingControls();
}

function syncMatchingControls() {
  const card = getSelectedQuestionCard();
  if (!isMatchingCard(card)) return;
  const btn = document.getElementById('btnCheckMatching');
  if (!btn) return;
  const selections = [...document.querySelectorAll('#mSpecialQuestion select[data-match-row]')];
  btn.disabled = matchingSubmissionBusy || answerShown || getActiveAnsweringTeamIdx() === null ||
    selections.length !== card.matching.rows.length || selections.some(s => s.value === '');
  if (answerShown) btn.textContent = 'Ответ открыт';
  else if (getActiveAnsweringTeamIdx() === null) btn.textContent = 'Все команды ответили';
  else btn.textContent = 'Дать ответ';
}

function submitMatchingAnswer() {
  const card = getSelectedQuestionCard();
  if (!isMatchingCard(card) || answerShown || matchingSubmissionBusy || getActiveAnsweringTeamIdx() === null) return;
  const selections = [...document.querySelectorAll('#mSpecialQuestion select[data-match-row]')];
  if (selections.length !== card.matching.rows.length || selections.some(s => s.value === '')) return;
  const isCorrect = selections.every((s, i) => Number(s.value) === card.matching.rows[i].correctIndex);
  matchingSubmissionBusy = true;
  try {
    optionsUsedInCurrentQuestion = false;
    judgeCurrentTeamAnswer(isCorrect);
    if (!isCorrect && getActiveAnsweringTeamIdx() === null) closeBuzzing();
  } finally {
    matchingSubmissionBusy = false;
    syncMatchingControls();
  }
}

function renderChallengeQuestion(card, container) {
  if (card.miniGame === 'eggs') return renderEggDuel(card, container);
  if (card.miniGame === 'movies' || card.miniGame === 'anime') return renderAnimeQuiz(card, container);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-primary matching-check';
  button.textContent = 'Вызов принят!';
  const instruction = document.createElement('div');
  instruction.className = 'challenge-instruction';
  instruction.style.display = 'none';
  instruction.textContent = card.a || '';
  button.onclick = () => {
    instruction.style.display = 'block';
    button.disabled = true;
  };
  container.append(button, instruction);
}

// Stop and detach only media owned by the question modal.
// Hiding a modal or removing a playing audio element alone does not stop playback.
function stopQuestionMedia() {
  stopEggDuel();
  stopAnimeQuiz();
  const mediaEl = document.getElementById('mMedia');
  if (!mediaEl) return;
  mediaEl.querySelectorAll('audio, video').forEach(player => {
    player.pause();
    player.removeAttribute('src');
    player.querySelectorAll('source').forEach(source => source.removeAttribute('src'));
    player.load();
  });
  mediaEl.innerHTML = '';
  mediaEl.style.display = 'none';
}

// Keep a single reversible question closure for the current host session.
function questionClosureSignature(question) {
  return JSON.stringify(question, (key, value) => key === 'played' ? undefined : value);
}

function getUndoQuestionTarget() {
  const snapshot = lastClosedQuestion;
  if (!snapshot) return null;
  const tIdx = state.topics.indexOf(snapshot.topic);
  const qIdx = tIdx < 0 ? -1 : snapshot.topic.questions.indexOf(snapshot.question);
  if (qIdx < 0 || questionClosureSignature(snapshot.question) !== snapshot.signature) return null;
  let subIdx = hasSubtopics(snapshot.question) ? null : 0;
  if (snapshot.subtopic) {
    subIdx = snapshot.question.subtopics?.indexOf(snapshot.subtopic);
    if (!Number.isInteger(subIdx) || subIdx < 0) return null;
  }
  return { tIdx, qIdx, subIdx };
}

function updateUndoQuestionButton() {
  const btn = document.getElementById('btnUndoQuestionClose');
  if (!btn) return;
  const target = getUndoQuestionTarget();
  btn.disabled = Boolean(currentCell) || !target;
  btn.title = target
    ? 'Вернуть ячейку на поле: ' + lastClosedQuestion.label
    : 'Нет закрытой ячейки для возврата';
}

function clearLastClosedQuestion() {
  lastClosedQuestion = null;
  updateUndoQuestionButton();
}

function captureQuestionClosure() {
  const topic = state.topics[currentCell.tIdx];
  const question = topic.questions[currentCell.qIdx];
  const subtopic = hasSubtopics(question) && Number.isInteger(currentCell.subIdx)
    ? question.subtopics[currentCell.subIdx] : null;
  const changedSubtopic = question.subtopicDisplay === 'board' && subtopic ? subtopic : null;
  return {
    topic, question, subtopic, changedSubtopic,
    signature: questionClosureSignature(question),
    label: getCurrentQuestionMetaLabel(),
    played: question.played,
    subPlayed: changedSubtopic?.played,
    jail: state.teams.filter(t => t.jailTurns > 0).map(team => ({
      team, before: team.jailTurns, after: team.jailTurns - 1
    }))
  };
}

function undoLastQuestionClose() {
  if (currentCell) return;
  if (!getUndoQuestionTarget()) {
    clearLastClosedQuestion();
    return;
  }
  const snapshot = lastClosedQuestion;
  lastClosedQuestion = null;
  snapshot.question.played = snapshot.played;
  if (snapshot.changedSubtopic) snapshot.changedSubtopic.played = snapshot.subPlayed;
  // Reverse only the jail turn consumed by closing this question, not later card effects.
  for (const { team, before, after } of snapshot.jail) {
    if (state.teams.includes(team) && team.jailTurns === after) team.jailTurns = before;
  }
  saveState(true);
  renderScoreboard();
  renderBoard();
}

function openQuestionModal(tIdx, qIdx, subIdx = null) {
  stopQuestionMedia();
  const topic = state.topics[tIdx];
  const qObj = topic.questions[qIdx];
  const hasSubs = hasSubtopics(qObj);

  const wholeChallenge = getAssignedChallenge(qObj, null);
  const isSubSelected = !hasSubs || (typeof subIdx === 'number' && subIdx >= 0 && subIdx < qObj.subtopics.length);
  currentCell = { tIdx, qIdx, subIdx: wholeChallenge && hasSubs ? null : isSubSelected ? (subIdx || 0) : null };
  optionsUsedInCurrentQuestion = false;
  matchingSubmissionBusy = false;
  manualVerdictTeamIdx = null;
  activeModalCard = getSelectedQuestionCard();

  answerShown = false;
  resetBuzzerRound(true);
  updateUndoQuestionButton();

  const questionPoints = getQuestionPoints(qObj, currentCell.subIdx);
  document.getElementById('mPoints').textContent = `${questionPoints} очков`;

  const gateEl = document.getElementById('mSubtopicGate');
  const gateBtns = document.getElementById('mGateButtons');
  const subBarEl = document.getElementById('mSubSubjects');
  const qBodyEl = document.getElementById('mQuestionBody');
  qBodyEl.classList.remove('stable-photos', 'matching-photos');
  qBodyEl.classList.remove('photo-revealed');
  const qActionsEl = document.getElementById('mQuestionActionBtns');
  const awardPanel = document.getElementById('mAwardPanel');

  awardPanel.style.display = 'none';
  document.getElementById('mAwardVal').textContent = questionPoints;
  const awardBtns = document.getElementById('mAwardButtons');
  awardBtns.innerHTML = '';
  state.teams.forEach((team, idx) => {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '4px';

    const plusBtn = document.createElement('button');
    plusBtn.className = `award-btn ${team.colorClass}`;
    plusBtn.textContent = `+${questionPoints} ${team.name}`;
    plusBtn.onclick = () => changeScore(idx, questionPoints);

    const minusBtn = document.createElement('button');
    minusBtn.className = 'award-btn btn-secondary';
    minusBtn.textContent = `-${questionPoints}`;
    minusBtn.onclick = () => changeScore(idx, -questionPoints);

    wrap.append(plusBtn, minusBtn);
    awardBtns.appendChild(wrap);
  });

  if (hasSubs && !isSubSelected && !wholeChallenge) {
    document.getElementById('mTopic').textContent = `${topic.title} — Выбор подтемы`;
    gateEl.style.display = 'flex';
    subBarEl.style.display = 'none';
    qBodyEl.style.display = 'none';
    qActionsEl.style.display = 'none';

    gateBtns.innerHTML = '';
    qObj.subtopics.forEach((subItem, i) => {
      const pill = document.createElement('button');
      pill.className = 'sub-pill';
      pill.textContent = (subItem.name || `Подтема ${i + 1}`) + ` — ${getQuestionPoints(qObj, i)}`;
      pill.onclick = () => openQuestionModal(tIdx, qIdx, i);
      gateBtns.appendChild(pill);
    });

    document.getElementById('questionModal').classList.add('active');
    return;
  }

  gateEl.style.display = 'none';
  qBodyEl.style.display = 'flex';
  qActionsEl.style.display = 'flex';

  const safeSubIdx = hasSubs ? currentCell.subIdx : 0;
  const card = getSelectedQuestionCard();
  activeModalCard = card;
  const hasPhoto = Boolean(card.image || card.answerImage);
  const hasMatchingPhotos = Boolean(isMatchingCard(card) && card.matching.rows.some(row => row.image));
  qBodyEl.classList.toggle('stable-photos', hasPhoto || hasMatchingPhotos);
  qBodyEl.classList.toggle('matching-photos', hasMatchingPhotos && !hasPhoto);

  document.getElementById('mTopic').textContent = hasSubs && !wholeChallenge
    ? `${topic.title} — ${qObj.subtopics[safeSubIdx].name}`
    : topic.title;
  const isHeavyChoice = isMatchingCard(card) && String(topic.title || '').trim().toLowerCase().replace(/ё/g, 'е') === 'тяжелый выбор';
  document.getElementById('mQuestion').textContent = isHeavyChoice ? 'Тяжелый выбор' : (card.q || '').replace(/\\n/g, '\n');

  if (hasSubs && !wholeChallenge) {
    subBarEl.innerHTML = '<span style="font-size:0.82rem; color:var(--text-muted); margin-right:4px;">Подтема:</span>';
    qObj.subtopics.forEach((subItem, i) => {
      const pill = document.createElement('span');
      pill.className = `sub-pill ${i === safeSubIdx ? 'active' : ''}`;
      pill.style.padding = '5px 13px';
      pill.style.fontSize = '0.88rem';
      pill.textContent = (subItem.name || `Подтема ${i + 1}`) + ` — ${getQuestionPoints(qObj, i)}`;
      pill.onclick = () => openQuestionModal(tIdx, qIdx, i);
      subBarEl.appendChild(pill);
    });
    subBarEl.style.display = 'flex';
  } else {
    subBarEl.style.display = 'none';
  }

  const mediaEl = document.getElementById('mMedia');
  if (card.image || card.answerImage) {
    const stage = document.createElement('div');
    stage.className = 'media-stage';

    const img = document.createElement('img');
    img.id = 'mQuestionPhoto';
    img.className = 'question-photo';
    if (card.image) img.src = card.image;
    else img.style.visibility = 'hidden';
    img.alt = 'Картинка к вопросу';
    stage.appendChild(img);

    if (card.maskImage) {
      const maskImg = document.createElement('img');
      maskImg.id = 'mMaskOverlay';
      maskImg.className = 'question-mask-overlay';
      maskImg.src = card.maskImage;
      maskImg.alt = 'Маска';
      stage.appendChild(maskImg);
    }

    mediaEl.appendChild(stage);
    mediaEl.style.display = 'block';
  }
  if (card.video) {
    const video = document.createElement('video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = card.video;
    video.style.cssText = 'display:block;max-width:100%;max-height:360px;margin:10px auto;border-radius:10px;';
    mediaEl.appendChild(video);
    mediaEl.style.display = 'block';
  }
  if (card.audio) {
    const aud = document.createElement('audio');
    aud.controls = true;
    aud.src = typeof normalizeGitHubMediaUrl === 'function' ? normalizeGitHubMediaUrl(card.audio) : card.audio;
    aud.style.cssText = 'margin-top:8px; width:100%;';
    mediaEl.appendChild(aud);
    mediaEl.style.display = 'block';
  }

  const fbEl = document.getElementById('mFeedback');
  fbEl.style.display = 'none';
  fbEl.className = 'feedback-banner';

  const optEl = document.getElementById('mOptions');
  const btnOpt = document.getElementById('btnShowOptions');
  optEl.style.display = 'none';
  optEl.classList.add('options-hidden');
  optEl.innerHTML = '';
  if (btnOpt) {
    btnOpt.textContent = 'Варианты (½ очков)';
  }
  const specialEl = document.getElementById('mSpecialQuestion');
  specialEl.innerHTML = '';
  specialEl.style.display = 'none';
  const matching = isMatchingCard(card);
  const challenge = isChallengeCard(card);
  const revealBtn = document.getElementById('btnRevealQuestionAnswer');
  if (revealBtn) revealBtn.style.display = challenge ? 'none' : '';
  if (matching || challenge) {
    btnOpt.style.display = 'none';
    specialEl.style.display = 'flex';
    if (matching) renderMatchingQuestion(card, specialEl);
    else renderChallengeQuestion(card, specialEl);
  } else if (card.options && card.options.length > 0) {
    btnOpt.style.display = 'inline-block';
    card.options.forEach((optText, oIdx) => {
      const div = document.createElement('div');
      div.className = 'option-item';
      div.textContent = optText;
      div.onclick = () => {
        optionsUsedInCurrentQuestion = true;
        updateVerdictPanelUI();
        const isRight = typeof card.correctIdx === 'number' && oIdx === card.correctIdx;
        div.classList.add(isRight ? 'correct' : 'wrong');
        judgeCurrentTeamAnswer(isRight);
      };
      optEl.appendChild(div);
    });
  } else {
    btnOpt.style.display = 'none';
  }

  const ansEl = document.getElementById('mAnswer');
  ansEl.style.display = 'none';
  ansEl.classList.toggle('matching-answer', matching);
  ansEl.textContent = matching ? 'Правильные соответствия:\n' + matchingAnswerText(card) : `Ответ: ${card.a || ''}`;

  updateVerdictPanelUI();
  document.getElementById('questionModal').classList.add('active');
}

function editCurrentQuestionFromModal() {
  if (!currentCell) return;
  const challenge = getAssignedChallenge(state.topics[currentCell.tIdx].questions[currentCell.qIdx], currentCell.subIdx);
  edTopicIdx = currentCell.tIdx;
  edQuestionIdx = currentCell.qIdx;
  edSubtopicIdx = typeof currentCell.subIdx === 'number' ? currentCell.subIdx : 0;
  closeQuestionModal(false);
  openVisualEditor();
  if (challenge) openChallengeManager(challenge.id);
}

function toggleOptions() {
  const optEl = document.getElementById('mOptions');
  const willShow = optEl.style.display === 'none';
  optEl.style.display = willShow ? 'grid' : 'none';
  optEl.classList.toggle('options-hidden', !willShow);
  if (willShow) {
    optionsUsedInCurrentQuestion = true;
    updateVerdictPanelUI();
  }
}

function revealAnswer() {
  const card = getSelectedQuestionCard();
  if (isChallengeCard(card)) return;
  answerShown = true;
  closeBuzzing();
  document.getElementById('mAnswer').style.display = 'block';
  document.getElementById('mQuestionBody').classList.add('photo-revealed');
  if (isMatchingCard(card)) {
    const special = document.getElementById('mSpecialQuestion');
    special.querySelectorAll('select[data-match-row]').forEach((select, i) => {
      select.value = String(card.matching.rows[i].correctIndex);
      select.disabled = true;
    });
    syncMatchingControls();
  }
  const maskEl = document.getElementById('mMaskOverlay');
  if (maskEl) maskEl.classList.add('revealed');
  if (activeModalCard && activeModalCard.answerImage) {
    const mediaEl = document.getElementById('mMedia');
    let photoEl = document.getElementById('mQuestionPhoto');
    if (!photoEl && mediaEl) {
      const stage = document.createElement('div');
      stage.className = 'media-stage';
      photoEl = document.createElement('img');
      photoEl.id = 'mQuestionPhoto';
      photoEl.className = 'question-photo';
      stage.appendChild(photoEl);
      mediaEl.prepend(stage);
      mediaEl.style.display = 'block';
    }
    if (photoEl) {
      photoEl.src = activeModalCard.answerImage;
      photoEl.style.visibility = '';
    }
  }
}

function toggleAwardPanel() {
  if (isChallengeCard(getSelectedQuestionCard())) {
    openScoreModal();
    return;
  }
  const p = document.getElementById('mAwardPanel');
  p.style.display = p.style.display === 'none' ? 'flex' : 'none';
}

function closeQuestionModal(markPlayed) {
  if (markPlayed && currentCell) lastClosedQuestion = captureQuestionClosure();
  stopQuestionMedia();
  if (markPlayed && currentCell) {
    const qObj = state.topics[currentCell.tIdx].questions[currentCell.qIdx];
    const isSplitOnBoard = hasSubtopics(qObj) && qObj.subtopicDisplay === 'board';
    if (isSplitOnBoard && typeof currentCell.subIdx === 'number' && qObj.subtopics[currentCell.subIdx]) {
      qObj.subtopics[currentCell.subIdx].played = true;
      qObj.played = qObj.subtopics.every(s => Boolean(s.played));
    } else {
      qObj.played = true;
    }
    state.teams.forEach(t => {
      if (t.jailTurns > 0) t.jailTurns -= 1;
    });
    saveState(true);
    renderScoreboard();
    renderBoard();
  }
  document.getElementById('questionModal').classList.remove('active');
  currentCell = null;
  activeModalCard = null;
  matchingSubmissionBusy = false;
  optionsUsedInCurrentQuestion = false;
  manualVerdictTeamIdx = null;
  answerShown = false;
  resetBuzzerRound(true);
  updateUndoQuestionButton();
}

function openScoreModal() {
  const container = document.getElementById('manualScoreInputs');
  container.innerHTML = '';
  state.teams.forEach((team, idx) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:10px;';
    row.innerHTML = `
      <span><strong>${team.name}</strong> (сейчас: ${team.score})</span>
      <input type="number" id="deltaInput_${idx}" placeholder="+/- очки" style="width:120px; padding:6px; border-radius:6px; border:none;" />
    `;
    container.appendChild(row);
  });
  document.getElementById('scoreModal').classList.add('active');
}

function applyManualScores() {
  let changed = false;
  state.teams.forEach((team, idx) => {
    const val = Number(document.getElementById(`deltaInput_${idx}`).value);
    if (!isNaN(val) && val !== 0) {
      if (typeof applyScoreDeltaWithRules === 'function') {
        applyScoreDeltaWithRules(idx, val);
      } else {
        team.score += val;
        updateTeamScoreDom(idx, team.score);
      }
      changed = true;
    }
  });
  if (changed) saveState(true);
  closeModal('scoreModal');
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

document.addEventListener('fullscreenchange', () => {
  const btn = document.getElementById('btnFullscreen');
  if (btn) {
    btn.textContent = document.fullscreenElement ? '🗗 Выйти' : '⛶ На весь экран';
  }
});
