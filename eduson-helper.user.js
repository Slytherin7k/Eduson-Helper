// ==UserScript==
// @name         Eduson Helper — помощник куратора
// @namespace    eduson-helper
// @version      1.62.7
// @description  Помощник куратора в OmniDesk: магнит заполняет карточку клиента из amoCRM (ФИО, email, телефон, курс, поддержка, админка), кнопка-ключ — логин-линки, кнопка-чат — готовые пинги в Телеграм и поиск по справочнику тегов Эдюсон
// @author       Astanina Natalia
// @homepageURL  https://github.com/Slytherin7k/Eduson-Helper
// @updateURL    https://raw.githubusercontent.com/Slytherin7k/Eduson-Helper/main/eduson-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Slytherin7k/Eduson-Helper/main/eduson-helper.user.js
// @match        https://eduson.amocrm.ru/*
// @match        https://*.omnidesk.ru/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      eduson.amocrm.ru
// @connect      amocrm.ru
// @connect      eduson.tv
// @connect      docs.google.com
// @connect      assets.eduson.academy
// @connect      eduson.academy
// @connect      app.notion.com
// @connect      notion.com
// @connect      notion.so
// @connect      amazonaws.com
// @connect      s3.amazonaws.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ================== НАСТРОЙКИ ================== */

  const AMO_SUBDOMAIN = 'eduson';

  const OMNI_FIELDS = {
    name:    '#field_1',
    email:   '#field_2',
    phone:   '#field_16',
    course:  '#field_4660',
    cluster: '#field_11786',
    support: '#field_7301',
    admin:   '#field_7302',
    superuser: '#field_10307',
  };

  const LABELS = {
    name:    ['полное имя', 'фио', 'имя', 'name'],
    email:   ['email', 'e-mail', 'почта'],
    phone:   ['телефон', 'phone'],
    course:  ['курс', 'course'],
    cluster: ['кластер', 'cluster'],
    support: ['поддержк', 'обслуживан'],
    admin:   ['админк', 'суперюзер', 'супер юзер', 'супер-юзер', 'admin'],
  };

  const RU = {
    name: 'ФИО', email: 'EMAIL', phone: 'ТЕЛЕФОН',
    course: 'КУРС', cluster: 'КЛАСТЕР', support: 'ДАТА ПОДДЕРЖКИ', admin: 'АДМИНКА',
  };

  const DEFAULT_SUPPORT_MONTHS = 12;

  // «Нейросети за 30 дней» — короткий курс: поддержка 3 месяца, как у Excel PRO,
  // поэтому год к дате покупки НЕ прибавляем (28.03.2026 → 28.06.2026).
  // Нужен и в маппинге курсов, и в запасной логике определения срока.
  const COURSE_30_DAYS_RE = /нейросет[а-я]*[^0-9]{0,20}30\s*(?:дн|ден)/i;

  // Всегда приводить имя к порядку «Фамилия Имя Отчество», как бы оно ни было записано в амо.
  // Заодно чинит РЕГИСТР, если имя пришло КАПСом или строчными.
  const NAME_FIO_ORDER = true;

  // Админка Эдюсона: искать ссылку на Super User и вписывать её в поле «АДМИНКА»
  const ADMIN_LOOKUP = true;
  const ADMIN_BASE   = 'https://www.eduson.tv';

  // Сопоставление названий курсов из amo → названия в OmniDesk
  // Формат: [регулярное_выражение_для_поиска_в_amo, название_в_омнидеске, месяцы_поддержки]
  // Если months === 0 — поддержки нет
  const COURSE_MAPPING = [
    // Excel
    [/excel.*тариф.*базовый/i, 'Excel Базовый (нет поддержки)', 0],
    [/excel.*базовый/i, 'Excel Базовый (нет поддержки)', 0],
    [/excel.*без поддержки/i, 'Excel Базовый (нет поддержки)', 0],
    [/excel.*про.*бухгалтер/i, 'Excel PRO (бухгалтер)', 3],
    [/excel.*pro.*бухгалтер/i, 'Excel PRO (бухгалтер)', 3],
    [/excel.*профессионал/i, 'Excel PRO (бухгалтер)', 3],
    [/excel.*тариф.*стандарт/i, 'Excel Стандарт', 12],
    [/excel.*стандарт/i, 'Excel Стандарт', 12],
    [/excel.*тариф.*премиум/i, 'Excel Премиум', 12],
    [/excel.*премиум/i, 'Excel Премиум', 12],
    [/excel.*тариф.*максимум/i, 'Excel Максимум', 12],
    [/excel.*максимум/i, 'Excel Максимум', 12],
    [/excel.*тариф.*мастер/i, 'Excel Мастер (+макросы, надстройки, дашборды)', 12],
    [/excel.*мастер/i, 'Excel Мастер (+макросы, надстройки, дашборды)', 12],

    // Нейросети: у курса «Нейросети за 30 дней» поддержка 3 месяца, а не год
    // (как у Excel PRO). Поэтому год не прибавляем: 28.03.2026 + 3 мес = 28.06.2026.
    [COURSE_30_DAYS_RE, 'Нейросети за 30 дней', 3],

    // Собственник
    [/собственник/i, 'Собственник', 24],

    // 1С
    [/1с.*базовый/i, '1С Базовый', 12],
    [/1с.*профессионал/i, '1С Профессионал', 12],
    [/1с.*эксперт/i, '1С Эксперт', 12],

    // HR: в омнике курс записан сокращением «HR BP» — по словам его не сопоставить
    [/hr[\s-]*(бизнес|bp\b)|бизнес[\s-]*партн[её]р/i, 'HR BP', 12],

    // Управление
    [/управление.*персонал/i, 'Управление персоналом', 12],
    [/управление.*проект/i, 'Управление проектами', 12],
    [/управление.*финанс/i, 'Управление финансами', 12],

    // Маркетинг
    [/маркетинг/i, 'Маркетинг', 12],
    [/smm/i, 'SMM', 12],
    [/таргет/i, 'Таргет', 12],

    // Дизайн
    [/дизайн/i, 'Дизайн', 12],
    [/figma/i, 'Figma', 12],
    [/photoshop/i, 'Photoshop', 12],

    // IT
    [/python/i, 'Python', 12],
    [/full[\s-]?stack|фул{1,2}[\s-]?ст[еэа]к/i, 'Fullstack на JavaScript', 12],
    [/javascript|js[\s-]?разработ/i, 'JavaScript-разработчик', 12],
    [/\bjava\b/i, 'Java', 12],
    [/sql/i, 'SQL', 12],

    // Аналитика / Data Science (в amo часто «Data scientist», в омнике — «Специалист Data Science»)
    [/(data.?scien|специалист data).*(pro|про)\b/i, 'Специалист Data Science. Тариф PRO', 12],
    [/data.?scien|специалист data|дата.?сай[еэ]нс/i, 'Специалист Data Science', 12],
  ];

  /* ================================================ */

  const VER = '1.62.7';
  const STORE_KEY = 'lastClient';
  const DEBUG_KEY = 'lastDebug';
  const IS_AMO  = location.hostname.endsWith('amocrm.ru');
  const IS_OMNI = location.hostname.endsWith('omnidesk.ru');
  const TAG = '[amohelper]';

  // Палитра — как у Возврат-мастера: голубой + чёрный/серый/белый, округлый шрифт.
  const HP_ACC = '#0284C7', HP_ACC_DK = '#075985', HP_ACC_LT = '#E0F2FE', HP_ACC_BD = '#BAE6FD';
  const HP_FONT = "'Nunito','Varela Round','Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif";

  // Переменные для перетаскивания
  let isDragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  // null → «поставить под кружком сверху по центру»; числа → куда перетащили
  let panelPosition = { x: null, y: null };

  // Загружаем сохранённую позицию (новый ключ — старую нижне-левую забываем)
  try {
    const saved = GM_getValue('helperPanelPos');
    if (saved) {
      panelPosition = JSON.parse(saved);
    }
  } catch (e) {}

  /* ---------- запросы к amoCRM ---------- */

  async function amoApi(path) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' },
    });
    if (!res.ok) throw new Error('amoCRM API вернул ' + res.status);
    return res.json();
  }

  function gmFetch(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        timeout: 15000,
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' },
        onload: function (res) {
          if (res.status === 200) {
            try { resolve(JSON.parse(res.responseText)); }
            catch (e) { reject(new Error('ответ амо не разбирается')); }
          } else if (res.status === 204) {
            resolve({});
          } else if (res.status === 401 || res.status === 403) {
            reject(new Error('NOAUTH'));
          } else {
            reject(new Error('амо ответило кодом ' + res.status));
          }
        },
        onerror: function () { reject(new Error('сеть или куки не пустили')); },
        ontimeout: function () { reject(new Error('долго нет ответа')); },
      });
    });
  }

  /* ---------- запросы к админке Эдюсона (только чтение HTML) ---------- */

  // Кэш GET-ответов на время ОДНОГО запуска магнита: findDealViaAdmin, lookupAdminLinks и
  // lookupAdminFio часто тянут одни и те же страницы супера/карточки — не качаем повторно.
  // Ставится в начале smartFillOmni, снимается в конце (см. `_admCache = ...`).
  let _admCache = null;
  function gmFetchRaw(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        timeout: 20000,
        headers: { 'Accept': 'text/html' },
        onload: function (res) {
          const finalUrl = res.finalUrl || url;
          if (/\/(sign_in|login|users\/sign_in|auth)/i.test(finalUrl)) { reject(new Error('NOAUTH')); return; }
          if (res.status === 200) { resolve(res.responseText || ''); }
          else if (res.status === 401 || res.status === 403) { reject(new Error('NOAUTH')); }
          else if (res.status === 0) { reject(new Error('NOAUTH')); }
          else { reject(new Error('админка ответила кодом ' + res.status)); }
        },
        onerror: function () { reject(new Error('сеть или куки не пустили в админку')); },
        ontimeout: function () { reject(new Error('админка долго не отвечает')); },
      });
    });
  }
  function gmFetchText(url) {
    if (_admCache) {
      if (_admCache.has(url)) return _admCache.get(url);
      const p = gmFetchRaw(url);
      _admCache.set(url, p);
      p.catch(function () { if (_admCache) _admCache.delete(url); }); // ошибку не кэшируем
      return p;
    }
    return gmFetchRaw(url);
  }

  function adminLooksLikeLogin(html) {
    return /type=["']password["']/i.test(html) && !/admin\/(super_users|users)\b/i.test(html);
  }

  function parseSuperUserIdsFromList(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ids = [];
    doc.querySelectorAll('table tr').forEach(function (tr) {
      let id = null;
      const a = tr.querySelector('a[href*="/admin/super_users/"]');
      if (a) { const m = a.getAttribute('href').match(/super_users\/(\d+)/); if (m) id = m[1]; }
      if (!id) {
        const td = tr.querySelector('td');
        if (td && /^\d{5,}$/.test((td.textContent || '').trim())) id = (td.textContent || '').trim();
      }
      if (id && ids.indexOf(id) === -1) ids.push(id);
    });
    return ids;
  }

  function parseUserRowsFromList(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = [];
    doc.querySelectorAll('table tr').forEach(function (tr) {
      const a = tr.querySelector('a[href*="/admin/users/"]');
      if (!a) return;
      const m = a.getAttribute('href').match(/\/admin\/users\/(\d+)/);
      if (m && !rows.some(r => r.uid === m[1])) rows.push({ uid: m[1], text: (tr.textContent || '') });
    });
    return rows;
  }

  function parseSuperUserIdFromUserCard(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const p = Array.prototype.find.call(doc.querySelectorAll('p'),
      pp => /^\s*Super User\s*:/i.test(pp.textContent || ''));
    if (!p) return null;
    const a = p.querySelector('a[href*="/admin/super_users/"]');
    if (!a) return null;
    const m = a.getAttribute('href').match(/super_users\/(\d+)/);
    return m ? m[1] : null;
  }

  function parseSuperUserCourses(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const courses = [];
    doc.querySelectorAll('table tr').forEach(function (tr) {
      const a = tr.querySelector('a[href*="/admin/companies/"]');
      if (a) {
        const t = (a.textContent || '').trim();
        if (t && courses.indexOf(t) === -1) courses.push(t);
      }
    });
    return courses;
  }

  function superUserUrl(id) { return ADMIN_BASE + '/admin/super_users/' + id + '?language=ru'; }

  function userCardUrl(uid) { return ADMIN_BASE + '/admin/users/' + uid + '?language=ru'; }

  /* ---------- ФИО клиента из админки Эдюсон ---------- */

  // «Похоже на настоящее ФИО»: 2–4 слова, только буквы (кириллица/латиница), дефис ок, без цифр.
  function adminNameLooksReal(s) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    if (!t || /[0-9@()\/#]/.test(t)) return false;
    const w = t.split(' ');
    return w.length >= 2 && w.length <= 4 &&
      w.every(function (x) { return /^[А-ЯЁа-яёA-Za-z][А-ЯЁа-яёA-Za-z-]*$/.test(x); });
  }
  function adminNameWords(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().split(' ')
      .filter(function (w) { return w.length >= 2 && /[А-ЯЁа-яёA-Za-z]/.test(w); });
  }
  function hasPatronymic(s) {
    return /(?:ович|евич|овна|евна|ична|инична|оглы|кызы|улы|уулу)\b/i.test(String(s || ''));
  }
  // Карточка юзера /admin/users/<id>: <h1> = «Фамилия Имя [Отчество]».
  // Админка иногда дублирует слова: «Иванов Иванов Пётр Петрович Петрович» → чистим.
  function parseAdminUserName(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let h1 = ((doc.querySelector('h1') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    h1 = h1.split(' ').filter(function (w, i, a) {
      return w.toLowerCase() !== (a[i - 1] || '').toLowerCase();
    }).join(' ');
    return adminNameLooksReal(h1) ? h1 : '';
  }

  // Почта студента из его карточки в админке (/admin/users/<id>): проще всего — параметр
  // user_email= в «Login link», иначе поле формы / mailto. Сотрудников @eduson.tv отсекаем.
  function parseAdminUserEmail(html) {
    const s = String(html || '');
    const m = s.match(/user_email=([^&"'\s<>]+%40[^&"'\s<>]+|[^&"'\s<>]+@[^&"'\s<>]+)/i);
    if (m) {
      let e = m[1];
      try { e = decodeURIComponent(e); } catch (err) {}
      e = e.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/@eduson\.tv$/i.test(e)) return e;
    }
    try {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      const inp = doc.querySelector('input[name="user[email]"], input#user_email');
      if (inp && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((inp.value || '').trim())) {
        const e = inp.value.trim().toLowerCase();
        if (!/@eduson\.tv$/i.test(e)) return e;
      }
      const ml = doc.querySelector('a[href^="mailto:"]');
      if (ml) {
        const e = (ml.getAttribute('href') || '').slice(7).split('?')[0].trim().toLowerCase();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/@eduson\.tv$/i.test(e)) return e;
      }
    } catch (e) {}
    return '';
  }

  // super_user HTML → все суб-аккаунты [{uid,email,phone,company}]. Копия для этого замыкания
  // (в модуле «Пинги» есть своя subUsersFromSuper — сюда она не видна).
  function superSubUsers(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let tbl = null;
    doc.querySelectorAll('table').forEach(function (t) {
      const head = ((t.querySelector('tr') || {}).textContent || '').toLowerCase();
      if (head.indexOf('email') !== -1 && head.indexOf('first name') !== -1) tbl = t;
    });
    if (!tbl) return [];
    const trs = [].slice.call(tbl.querySelectorAll('tr'));
    const heads = [].slice.call((trs[0] || tbl).querySelectorAll('th,td')).map(function (x) { return x.textContent.trim().toLowerCase(); });
    const iE = heads.indexOf('email'), iP = heads.indexOf('phone'), iC = heads.indexOf('company');
    return trs.slice(1).map(function (tr) {
      const a = tr.querySelector('a[href*="/admin/users/"]');
      const m = a && a.getAttribute('href').match(/\/admin\/users\/(\d+)/);
      if (!m) return null;
      const c = [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent.replace(/\s+/g, ' ').trim(); });
      return { uid: m[1], email: (c[iE] || '').toLowerCase(), phone: c[iP] || '', company: iC >= 0 ? (c[iC] || '') : '' };
    }).filter(Boolean);
  }

  // ФИО клиента из правой панели OmniDesk (в этом замыкании нет sidebarValue из модуля «Пинги»).
  function omniCardStudentName() {
    const labs = document.querySelectorAll('.right_info_panels *, #info_panel_wrap *, .info_panel_nano *');
    for (const el of labs) {
      const t = (el.textContent || '').replace(/ /g, ' ').trim();
      if (t.length > 40 || !/^(полное имя|фио|имя)$/i.test(t)) continue;
      let v = el.nextElementSibling && el.nextElementSibling.textContent;
      if (!v && el.parentElement) v = el.parentElement.textContent.replace(t, '');
      v = (v || '').replace(/\s+/g, ' ').trim();
      if (v && v !== '—' && v !== '-') return v;
    }
    const el = document.querySelector(OMNI_FIELDS.name);
    if (el && (el.value || '').trim()) return el.value.trim();
    return '';
  }

  // Набор слов ФИО (строчные, ё→е, латиница/кириллица, ≥2 букв). Для сравнения «тот же человек».
  // Латиница переводится в кириллицу (fioToCyr): «Ivanov Ivan» = «Иванов Иван».
  function nameWordSet(s) {
    return new Set(fioToCyr(String(s || '')).toLowerCase().replace(/ё/g, 'е')
      .split(/[^a-zа-я0-9]+/).filter(function (w) { return w.length >= 2 && /[a-zа-я]/.test(w); }));
  }
  // «Это тот же человек»: совпали минимум 2 слова ФИО (фамилия+имя), в любом порядке;
  // либо у одного из имён всего одно слово и оно совпало.
  function sameName(a, b) {
    const A = nameWordSet(a), B = nameWordSet(b);
    if (!A.size || !B.size) return false;
    let common = 0;
    A.forEach(function (w) { if (B.has(w)) common++; });
    return common >= 2 || (common >= 1 && Math.min(A.size, B.size) === 1);
  }
  // Строка из списка /admin/users содержит нашу почту?
  function rowHasEmail(text, emails) {
    const t = String(text || '').toLowerCase();
    return (emails || []).some(function (e) { return e && t.indexOf(String(e).toLowerCase()) !== -1; });
  }
  // Сколько наших amo/roistat id встретилось в «Tracking info» строки/карточки админки.
  // Это надёжнее сверки по ФИО/почте: у студента на платформе почта бывает другая (yandex vs gmail),
  // а ФИО в amo часто пустое — но amo_contact_id / amo_lead_id / roistat_id совпадают точно.
  function trackingIdHits(text, data) {
    const s = String(text || '');
    const hit = function (v) {
      v = String(v == null ? '' : v).replace(/\D/g, '');
      if (v.length < 4) return false;
      return new RegExp('(^|[^0-9])' + v + '([^0-9]|$)').test(s);
    };
    let n = 0;
    if (hit(data.amoContactId)) n++;
    if (hit(data.roistat)) n++;
    if (hit(data.amoLeadId)) n++;
    if (data.cardAmoId && String(data.cardAmoId) !== String(data.amoLeadId) && hit(data.cardAmoId)) n++;
    return n;
  }
  // Страница Super User: таблица Sub Users (колонки First Name / Last Name).
  // Строку выбираем по совпадению почты/телефона клиента, иначе первую с полным именем. → «Фамилия Имя».
  function parseSuperUserSubName(html, emails, phones) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const digits = function (s) { return String(s || '').replace(/\D/g, '').slice(-10); };
    const wantE = (emails || []).map(function (e) { return String(e).toLowerCase().trim(); }).filter(Boolean);
    const wantP = (phones || []).map(digits).filter(Boolean);
    let tbl = null;
    doc.querySelectorAll('table').forEach(function (t) {
      const head = ((t.querySelector('tr') || {}).textContent || '').toLowerCase();
      if (head.indexOf('first name') !== -1 && head.indexOf('last name') !== -1) tbl = t;
    });
    if (!tbl) return '';
    const heads = [].map.call(tbl.querySelectorAll('tr')[0].querySelectorAll('th,td'),
      function (x) { return x.textContent.trim().toLowerCase(); });
    const iF = heads.indexOf('first name'), iL = heads.indexOf('last name');
    const iE = heads.indexOf('email'), iP = heads.indexOf('phone');
    if (iF < 0 || iL < 0) return '';
    const rows = [].slice.call(tbl.querySelectorAll('tr'), 1).map(function (tr) {
      return [].map.call(tr.querySelectorAll('td'), function (td) { return td.textContent.trim(); });
    });
    const compose = function (r) {
      const first = (r[iF] || '').replace(/\s+/g, ' ').trim();
      const last = (r[iL] || '').replace(/\s+/g, ' ').trim();
      return (last && first) ? last + ' ' + first : '';
    };
    let match = rows.find(function (r) {
      return (iE >= 0 && wantE.indexOf((r[iE] || '').toLowerCase()) !== -1) ||
             (iP >= 0 && wantP.indexOf(digits(r[iP])) !== -1);
    });
    const fio = (match && compose(match)) || (rows.map(compose).find(Boolean) || '');
    return adminNameLooksReal(fio) ? fio : '';
  }

  // Полное ФИО клиента из админки Эдюсон. Использует те же ссылки, что и заполнение поля «АДМИНКА»
  // (мемоизированный lookupAdminLinks), поэтому лишних поисков не делает.
  async function lookupAdminFio(data, seed) {
    if (!ADMIN_LOOKUP) return '';
    let r;
    try { r = await getAdminLinks(data); }
    catch (e) { return ''; }
    const links = (r && r.links) || [];
    const emails = (data.emails || []).concat((seed && seed.emails) || []);
    const phones = (data.phones || []).concat((seed && seed.phones) || []);
    for (const l of links.slice(0, 4)) {
      try {
        const html = await gmFetchText(l.url);
        if (adminLooksLikeLogin(html)) return '';
        const fio = /\/admin\/super_users\//.test(l.url)
          ? parseSuperUserSubName(html, emails, phones)
          : parseAdminUserName(html);
        if (fio) return fio;
      } catch (e) { if (e.message === 'NOAUTH') return ''; }
    }
    return '';
  }

  // Мемоизация lookupAdminLinks по объекту data — чтобы магнит не искал в админке дважды
  // (один раз для ФИО, второй раз для поля «АДМИНКА»). WeakMap: в GM-хранилище ничего лишнего.
  const _adminLinksCache = new WeakMap();
  function getAdminLinks(data) {
    if (!_adminLinksCache.has(data)) _adminLinksCache.set(data, lookupAdminLinks(data));
    return _adminLinksCache.get(data);
  }
  // Выбор между именем из амо и из админки: берём то, где больше слов;
  // при равенстве — где есть отчество; иначе оставляем амо.
  // amoRaw/adminRaw — исходные написания (до перевода латиницы): при равной полноте лучше то,
  // что изначально было по-русски, чем переведённое с латиницы.
  function fullerName(amoName, adminName, amoRaw, adminRaw) {
    const a = adminNameWords(amoName).length, b = adminNameWords(adminName).length;
    if (b > a) return adminName;
    if (b === a && b >= 2 && hasPatronymic(adminName) && !hasPatronymic(amoName)) return adminName;
    if (b === a && b >= 2 && hasPatronymic(adminName) === hasPatronymic(amoName) &&
        /[A-Za-z]/.test(amoRaw || '') && !/[A-Za-z]/.test(adminRaw || '')) return adminName;
    return amoName || adminName;
  }

  // «Login link» на карточке юзера (/admin/users/<id>) — вход без пароля.
  // Это по сути пароль: не логируем, не храним, только в буфер / ПКМ→инкогнито.
  function parseLoginLink(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const a = Array.prototype.find.call(doc.querySelectorAll('a'),
      function (x) { return /^\s*login\s*link\s*$/i.test(x.textContent || ''); });
    if (!a) return null;
    let href = (a.getAttribute('href') || '').trim();
    if (!href) return null;
    try { href = new URL(href, ADMIN_BASE).href; } catch (e) {}
    return /^https?:\/\//i.test(href) ? href : null;
  }

  // Название курса на карточке юзера в админке: строка "Company: <a>Название</a>".
  // Берём САМЫЙ МАЛЕНЬКИЙ элемент со словом "Company:" и ссылкой на компанию — иначе цепляем меню.
  function parseUserCardCourse(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let best = null, bestLen = 1e9;
    doc.querySelectorAll('p, div, td, li, span').forEach(function (e) {
      const t = e.textContent || '';
      if (!/company\s*:/i.test(t)) return;
      if (!e.querySelector('a[href*="/admin/companies/"]')) return;
      if (t.length < bestLen) { best = e; bestLen = t.length; }
    });
    const a = best && best.querySelector('a[href*="/admin/companies/"]');
    return a ? (a.textContent || '').trim() : '';
  }

  // Почта из логин-линка (для отсева сотрудников @eduson.tv).
  function loginLinkEmail(url) {
    try { return (new URL(url)).searchParams.get('user_email') || ''; } catch (e) { return ''; }
  }

  // Достаёт логин-линки ПО ПОЛЮ «АДМИНКА» карточки OmniDesk (ту ссылку, что уже нашёл магнит),
  // а не свободным поиском по почте — иначе можно попасть на чужой/демо-аккаунт с похожей почтой.
  function readAdminUrlsFromCard() {
    let el = document.querySelector(OMNI_FIELDS.admin);
    if (!el || !isVisible(el)) el = findOmniInput(LABELS.admin);
    const raw = el ? String(el.value || el.textContent || '') : '';
    const out = { superIds: [], userIds: [] };
    (raw.match(/\/admin\/super_users\/(\d+)/g) || []).forEach(function (m) {
      const id = m.match(/(\d+)/)[1];
      if (out.superIds.indexOf(id) === -1) out.superIds.push(id);
    });
    (raw.match(/\/admin\/users\/(\d+)/g) || []).forEach(function (m) {
      const id = m.match(/(\d+)/)[1];
      if (out.userIds.indexOf(id) === -1) out.userIds.push(id);
    });
    return out;
  }

  // Возвращает { links: [{course, url}], error: null|'NOAUTH'|'ADMINKA_EMPTY'|текст }
  // onProg(title) — необязательный колбэк для плашки-прогресса.
  async function lookupLoginLinks(onProg) {
    const src = readAdminUrlsFromCard();
    if (!src.superIds.length && !src.userIds.length) {
      return { links: [], error: 'ADMINKA_EMPTY' };
    }
    let authError = false, lastErr = '';
    const userIds = src.userIds.slice();
    const grab = function (url) { return gmFetchText(url).then(function (h) { return { h: h }; }, function (e) { return { err: e }; }); };
    const noteErr = function (r) { if (r.err) { if (r.err.message === 'NOAUTH') authError = true; else lastErr = r.err.message; return true; } return false; };

    // super_user → его sub-users (все страницы супера — параллельно)
    if (src.superIds.length) {
      if (onProg) onProg('Открываю супер-аккаунт…');
      const pages = await Promise.all(src.superIds.slice(0, 4).map(function (sid) { return grab(superUserUrl(sid)); }));
      pages.forEach(function (r) {
        if (noteErr(r)) return;
        if (adminLooksLikeLogin(r.h)) { authError = true; return; }
        const doc = new DOMParser().parseFromString(r.h, 'text/html');
        doc.querySelectorAll('table tr a[href*="/admin/users/"]').forEach(function (a) {
          const m = (a.getAttribute('href') || '').match(/\/admin\/users\/(\d+)/);
          if (m && userIds.indexOf(m[1]) === -1) userIds.push(m[1]);
        });
      });
    }

    // карточки студента — тоже параллельно (это было самым долгим: до 8 больших страниц по очереди)
    const ids = userIds.slice(0, 8);
    if (onProg) onProg('Читаю карточки студента в админке' + (ids.length > 1 ? ' (' + ids.length + ')' : '') + '…');
    const cards = await Promise.all(ids.map(function (uid) { return grab(userCardUrl(uid)); }));
    const links = [];
    cards.forEach(function (r) {
      if (noteErr(r)) return;
      if (adminLooksLikeLogin(r.h)) { authError = true; return; }
      const ll = parseLoginLink(r.h);
      if (ll && !/@eduson\.tv$/i.test(loginLinkEmail(ll)) && !links.some(function (x) { return x.url === ll; })) {
        links.push({ course: parseUserCardCourse(r.h), url: ll });
      }
    });

    if (!links.length) {
      return { links: [], error: authError ? 'NOAUTH' : (lastErr || 'на карточке(ах) в админке нет «Login link»') };
    }
    return { links: links, error: null };
  }

  // Запасной путь, если поле АДМИНКА пустое: строгий поиск по amo-номеру (без свободного email).
  async function lookupLoginLinksByAmoId(amoId) {
    if (!amoId) return { links: [], error: 'нет amo-номера' };
    let authError = false, lastErr = '';
    try {
      const listHtml = await gmFetchText(ADMIN_BASE + '/admin/users?language=ru&q=' + encodeURIComponent(amoId));
      if (adminLooksLikeLogin(listHtml)) return { links: [], error: 'NOAUTH' };
      const rows = parseUserRowsFromList(listHtml).filter(function (r) { return r.text.indexOf(String(amoId)) !== -1; });
      const links = [];
      for (const r of rows.slice(0, 6)) {
        const card = await gmFetchText(userCardUrl(r.uid));
        if (adminLooksLikeLogin(card)) { authError = true; continue; }
        const ll = parseLoginLink(card);
        if (ll && !/@eduson\.tv$/i.test(loginLinkEmail(ll)) && !links.some(function (x) { return x.url === ll; })) {
          links.push({ course: parseUserCardCourse(card), url: ll });
        }
      }
      if (links.length) return { links: links, error: null };
      return { links: [], error: authError ? 'NOAUTH' : 'по amo-номеру карточка в админке не нашлась' };
    } catch (e) {
      return { links: [], error: e.message === 'NOAUTH' ? 'NOAUTH' : e.message };
    }
  }

  // Из HTML/текста админки достаём amo_lead_id / amo_contact_id (в «Tracking info» вида
  // {"amo_lead_id"=>"46492748", "amo_contact_id"=>"72877002", ...}).
  function collectAmoIds(text, leadIds, contactIds) {
    const s = String(text || '');
    (s.match(/amo[_\-\s]*lead[_\-\s]*id["'\s]*(?:=>|:)?["'\s]*(\d{4,})/gi) || []).forEach(function (m) {
      const id = (m.match(/(\d{4,})/) || [])[1];
      if (id && leadIds.indexOf(id) === -1) leadIds.push(id);
    });
    (s.match(/amo[_\-\s]*contact[_\-\s]*id["'\s]*(?:=>|:)?["'\s]*(\d{4,})/gi) || []).forEach(function (m) {
      const id = (m.match(/(\d{4,})/) || [])[1];
      if (id && contactIds.indexOf(id) === -1) contactIds.push(id);
    });
  }

  // Запасной путь для СДЕЛКИ: активной сделки в амо по почте не нашлось →
  // идём в админку Эдюсон, ищем по почте/телефону, берём amo_lead_id из «Tracking info»
  // (в списке /admin/users он часто виден сразу; иначе — открываем карточку юзера и его Super User),
  // затем по этому номеру берём выигранную сделку из амо.
  async function findDealViaAdmin(seed, api) {
    const queries = [];
    (seed.emails || []).forEach(function (e) { if (e && !/@eduson\.tv$/i.test(e)) queries.push(e); });
    (seed.phones || []).forEach(function (p) { const d = String(p).replace(/\D/g, ''); if (d.length >= 10) queries.push(d.slice(-10)); });
    if (!queries.length) return {};

    let auth = false;
    const leadIds = [], contactIds = [];

    // Списки по всем запросам (почта/телефон) — параллельно.
    const qList = queries.slice(0, 3);
    const listHtmls = await Promise.all(qList.map(function (q) {
      return gmFetchText(ADMIN_BASE + '/admin/users?language=ru&q=' + encodeURIComponent(q))
        .then(function (h) { return h; }, function (e) { return e && e.message === 'NOAUTH' ? '__NOAUTH__' : ''; });
    }));
    for (let qi = 0; qi < qList.length; qi++) {
      const listHtml = listHtmls[qi];
      if (listHtml === '__NOAUTH__') { auth = true; continue; }
      if (!listHtml) continue;
      if (adminLooksLikeLogin(listHtml)) { auth = true; continue; }

      collectAmoIds(listHtml, leadIds, contactIds);            // трекинг часто прямо в списке
      if (leadIds.length || contactIds.length) break;

      const rows = parseUserRowsFromList(listHtml);
      for (const r of rows.slice(0, 3)) {
        collectAmoIds(r.text, leadIds, contactIds);
        let card = '';
        try { card = await gmFetchText(userCardUrl(r.uid)); }
        catch (e) { if (e.message === 'NOAUTH') auth = true; continue; }
        if (adminLooksLikeLogin(card)) { auth = true; continue; }
        collectAmoIds(card, leadIds, contactIds);

        const suId = parseSuperUserIdFromUserCard(card);       // Super User → его sub-users
        if (suId && !leadIds.length) {
          try {
            const sup = await gmFetchText(superUserUrl(suId));
            if (!adminLooksLikeLogin(sup)) {
              collectAmoIds(sup, leadIds, contactIds);
              const sdoc = new DOMParser().parseFromString(sup, 'text/html');
              const subUids = [];
              sdoc.querySelectorAll('table tr a[href*="/admin/users/"]').forEach(function (a) {
                const mm = (a.getAttribute('href') || '').match(/\/admin\/users\/(\d+)/);
                if (mm && mm[1] !== r.uid && subUids.indexOf(mm[1]) === -1) subUids.push(mm[1]);
              });
              for (const su of subUids.slice(0, 3)) {
                try { const sc = await gmFetchText(userCardUrl(su)); if (!adminLooksLikeLogin(sc)) collectAmoIds(sc, leadIds, contactIds); }
                catch (e) {}
              }
            }
          } catch (e) {}
        }
        if (leadIds.length) break;
      }
      if (leadIds.length || contactIds.length) break;
    }

    // по найденным lead_id — берём выигранную сделку
    for (const lid of leadIds.slice(0, 8)) {
      try {
        const l = await api('/api/v4/leads/' + lid + '?with=contacts');
        if (l && l.id && isWon(l)) return { lead: l };
      } catch (e) { if (e.message === 'NOAUTH') return { error: 'NOAUTH' }; }
    }
    // выигранных по lead_id нет — пробуем контакт
    for (const cid of contactIds.slice(0, 4)) {
      try {
        const c = await api('/api/v4/contacts/' + cid + '?with=leads');
        if (c && c.id) return { contact: c };
      } catch (e) { if (e.message === 'NOAUTH') return { error: 'NOAUTH' }; }
    }
    return auth ? { error: 'NOAUTH' } : {};
  }

  // Совпадение курса обращения с курсом карточки в админке (по общим словам).
  function courseTokens(s) {
    return normCourse(s).split(' ').filter(function (w) {
      return w.length >= 3 && ['pro', 'про', 'для', 'при', 'тариф', 'курс'].indexOf(w) === -1;
    });
  }
  function courseOverlap(a, b) {
    const A = courseTokens(a), B = courseTokens(b);
    if (!A.length || !B.length) return 0;
    let n = 0;
    A.forEach(function (w) { if (B.indexOf(w) !== -1) n++; });
    return n;
  }
  function pickLoginLinkByCourse(links, target) {
    if (links.length <= 1) return links[0] || null;
    if (!target) return null;
    const scored = links.map(function (l) { return { l: l, s: courseOverlap(l.course, target) }; })
      .sort(function (x, y) { return y.s - x.s; });
    if (scored[0].s >= 2 && scored[0].s > (scored[1] ? scored[1].s : 0)) return scored[0].l;
    return null;
  }

  // Возвращает { links:[{url,courses,name}], isSuper:bool, error, ambiguous:bool }
  // isSuper=true  → это Super User, links ведут на /admin/super_users/<N>, ставим галочку СУПЕРЮЗЕР
  // isSuper=false → Super User нет, links ведут на карточку(и) юзера /admin/users/<id>
  //
  // ВАЖНО (кейс 568-975223, Попова Анна): при B2B-сделке один amo_lead_id висит на ДЕСЯТКАХ
  // юзеров (все участники обучения), у всех в трекинге один и тот же amo_contact_id покупателя.
  // Поэтому: по общему ключу (lead) берём ТОЛЬКО строки, где ФИО/почта совпали с нашим клиентом;
  // без совпадения по ФИО/почте — ничего не вставляем (лучше пусто, чем 20 чужих карточек).
  async function lookupAdminLinks(data) {
    const wantName = data.name || '';
    // Почты и из амо, и с карточки OmniDesk (если в амо пусто — ищем по омни-почте).
    const wantEmails = [];
    (data.emails || []).concat(data.cardEmails || []).forEach(function (e) {
      const c = String(e).toLowerCase().trim();
      if (c && !/@eduson\.tv$/i.test(c) && wantEmails.indexOf(c) === -1) wantEmails.push(c);
    });
    const canVerify = !!(wantName || wantEmails.length);

    // специфичные ключи (укажут на конкретного человека) — вперёд; общий lead — в конец
    const specific = [];
    if (data.amoContactId) specific.push(String(data.amoContactId));
    if (data.roistat) specific.push(String(data.roistat)); // ройстат — когда почты нет ни в амо, ни в омни
    wantEmails.slice(0, 3).forEach(function (e) { specific.push(e); });
    const shared = [];
    if (data.cardAmoId && String(data.cardAmoId) !== String(data.amoLeadId)) shared.push(String(data.cardAmoId));
    if (data.amoLeadId) shared.push(String(data.amoLeadId));
    const keys = specific.concat(shared);
    if (!keys.length) return { links: [], isSuper: false, error: null };

    let authError = false, lastErr = '';

    // 1. Ищем строки в /admin/users по каждому ключу (до первого попадания)
    const userRows = [];
    for (let ki = 0; ki < keys.length; ki++) {
      const q = keys[ki];
      const isShared = ki >= specific.length;
      let raw;
      try {
        const html = await gmFetchText(ADMIN_BASE + '/admin/users?language=ru&q=' + encodeURIComponent(q));
        if (adminLooksLikeLogin(html)) { authError = true; continue; }
        raw = parseUserRowsFromList(html);
      } catch (e) { if (e.message === 'NOAUTH') authError = true; else lastErr = e.message; continue; }
      if (!raw.length) continue;

      let rows;
      if (isShared) {
        // общий ключ: только совпавшие по ФИО/почте; без возможности проверить — пропускаем
        if (!canVerify) continue;
        rows = raw.filter(function (r) { return sameName(r.text, wantName) || rowHasEmail(r.text, wantEmails); });
        if (!rows.length) continue;
      } else {
        rows = raw;
        // специфичный ключ вернул подозрительно много — тоже сузим по ФИО/почте, если можем
        if (canVerify && raw.length > 3) {
          const strict = raw.filter(function (r) { return sameName(r.text, wantName) || rowHasEmail(r.text, wantEmails); });
          if (strict.length) rows = strict;
        }
      }
      rows.forEach(function (r) { if (!userRows.some(function (u) { return u.uid === r.uid; })) userRows.push(r); });
      if (userRows.length) break;
    }
    if (!userRows.length) return { links: [], isSuper: false, error: authError ? 'NOAUTH' : (lastErr || null) };

    // 2. Открываем карточки ПАРАЛЛЕЛЬНО (было — по очереди до 10 больших страниц),
    //    затем сверяем ФИО/почту по самой карточке в исходном порядке.
    const superIds = [], cardUrls = [], nameByKey = {}, foundEmails = [], foundPhones = [];
    const addEmail = function (e) {
      e = String(e || '').toLowerCase().trim();
      if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/@eduson\.tv$/i.test(e) && !/\+\w*\d{3,}@/.test(e) && foundEmails.indexOf(e) === -1) foundEmails.push(e);
    };
    const addPhone = function (p) {
      const d = String(p || '').replace(/\D/g, '');
      if (d.length >= 10 && !foundPhones.some(function (x) { return String(x).replace(/\D/g, '').slice(-10) === d.slice(-10); })) foundPhones.push(p);
    };
    const rows2 = userRows.slice(0, 10);
    const cards = await Promise.all(rows2.map(function (r) {
      return gmFetchText(userCardUrl(r.uid)).then(function (h) { return { h: h }; }, function (e) { return { err: e }; });
    }));
    rows2.forEach(function (r, i) {
      const res = cards[i];
      if (res.err) { if (res.err.message === 'NOAUTH') authError = true; else lastErr = res.err.message; return; }
      const card = res.h;
      if (adminLooksLikeLogin(card)) { authError = true; return; }
      // Совпали 2+ наших amo/roistat id в трекинге (или ровно 1 при единственной строке) —
      // это точно наш студент, даже если ФИО в amo пусто, а почта на платформе другая.
      const strongId = trackingIdHits(String(r.text || '') + ' ' + card, data);
      const trackOk = (strongId >= 2 && rows2.length <= 4) || (strongId >= 1 && rows2.length === 1);
      if (canVerify && !trackOk) {
        const cardName = parseAdminUserName(card);
        const emailOk = wantEmails.some(function (e) { return card.toLowerCase().indexOf(e) !== -1; });
        const nameOk = sameName(cardName || r.text, wantName);
        if (!emailOk && !nameOk) return; // не наш человек — мимо
      }
      addEmail(parseAdminUserEmail(card));
      const suId = parseSuperUserIdFromUserCard(card);
      const nm = parseAdminUserName(card) ||
        (String(r.text || '').replace(/^\s*\d+\s*/, '').match(/^[А-ЯЁA-Z][А-ЯЁа-яёA-Za-z-]+(?:\s+[А-ЯЁA-Z][А-ЯЁа-яёA-Za-z-]+){0,2}/) || ['аккаунт'])[0];
      if (suId) {
        if (superIds.indexOf(suId) === -1) { superIds.push(suId); nameByKey['s' + suId] = nm; }
      } else {
        const u = userCardUrl(r.uid);
        if (cardUrls.indexOf(u) === -1) { cardUrls.push(u); nameByKey[u] = nm; }
      }
    });

    if (superIds.length) {
      const ids = superIds.slice(0, 8);
      const pages = await Promise.all(ids.map(function (id) {
        return gmFetchText(superUserUrl(id)).then(function (p) { return p; }, function () { return ''; });
      }));
      const wantP10 = (data.phones || []).map(function (p) { return String(p).replace(/\D/g, '').slice(-10); }).filter(function (p) { return p.length === 10; });
      const links = ids.map(function (id, i) {
        const page = pages[i];
        const ok = page && !adminLooksLikeLogin(page);
        const courses = ok ? parseSuperUserCourses(page) : [];
        // Почту/телефон студента на карточке /admin/users не видно — берём из таблицы Sub Users суперюзера.
        if (ok) {
          const subs = superSubUsers(page);
          let pick = null;
          if (data.course) {
            let bestS = 0;
            subs.forEach(function (s) { const sc = courseOverlap(s.company, data.course); if (sc >= 2 && sc > bestS) { bestS = sc; pick = s; } });
          }
          if (!pick) pick = subs.find(function (s) { return userRows.some(function (u) { return u.uid === s.uid; }); });
          if (!pick && wantP10.length) {
            const byPh = subs.filter(function (s) { return wantP10.indexOf(String(s.phone).replace(/\D/g, '').slice(-10)) !== -1; });
            if (byPh.length === 1) pick = byPh[0];
          }
          if (!pick && subs.length === 1) pick = subs[0];
          if (pick) { addEmail(pick.email); addPhone(pick.phone); }
        }
        return { url: superUserUrl(id), courses: courses, name: nameByKey['s' + id] || '' };
      });
      return { links: links, isSuper: true, error: null, ambiguous: links.length > 1, emails: foundEmails, phones: foundPhones };
    }
    if (cardUrls.length) {
      return {
        links: cardUrls.map(function (u) { return { url: u, courses: [], name: nameByKey[u] || '' }; }),
        isSuper: false, error: null, ambiguous: cardUrls.length > 1, emails: foundEmails, phones: foundPhones,
      };
    }
    return { links: [], isSuper: false, error: authError ? 'NOAUTH' : (lastErr || null), emails: foundEmails, phones: foundPhones };
  }

  function fillAdminField(links) {
    let el = document.querySelector(OMNI_FIELDS.admin);
    if (!el || !isVisible(el)) el = findOmniInput(LABELS.admin);
    if (!el) return { ok: false, why: 'поле «АДМИНКА» не нашлось (карточка в режиме «Изменить»?)' };
    const urls = links.map(function (l) { return l.url; });
    const val = (el.tagName === 'TEXTAREA') ? urls.join('\n') : urls.join(' ');
    setNativeValue(el, val);
    return (el.value || '').trim() ? { ok: true } : { ok: false, why: 'написала, но значение не прижилось' };
  }

  /* ---------- галочка СУПЕРЮЗЕР в карточке OmniDesk ---------- */
  const omniPage = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const omniUserPanel = '#info_user_info_panel';
  const omniSuperuserSelector = omniUserPanel + ' input' + OMNI_FIELDS.superuser + '[type="checkbox"]';

  function editableOmniSuperuser() {
    return Array.from(document.querySelectorAll(omniSuperuserSelector)).find(function (input) {
      return !input.matches(':disabled') && isVisible(input.closest('.icheckbox_square-blue') || input);
    });
  }

  function setOmniSuperuser() {
    const input = editableOmniSuperuser();
    if (!input) return false;
    if (!input.checked) {
      const helper = input.parentElement.querySelector('.iCheck-helper');
      if (helper) helper.click();
      if (input.isConnected && !input.checked) {
        const widget = omniPage.jQuery && omniPage.jQuery(input);
        if (helper && widget && widget.data('iCheck')) widget.iCheck('check');
        else input.click();
      }
    }
    // Обработчик события может заменить блок карточки, поэтому читаем поле заново.
    const current = editableOmniSuperuser();
    return !!(current && current.checked);
  }

  async function runAdminFill(data, ok, miss, caseUrl) {
    if (!ADMIN_LOOKUP) return;
    if (!data.amoLeadId && !data.amoContactId && !data.cardAmoId && !data.roistat
        && !(data.emails || []).length && !(data.cardEmails || []).length) {
      miss.push(RU.admin + ' — нет amo-номера/почты, чтобы искать в админке');
      return;
    }
    let r;
    try { r = await getAdminLinks(data); }
    catch (e) { miss.push(RU.admin + ' — ошибка: ' + e.message); return; }

    let links = r.links || [];
    // Несколько совпадений (у студента 2+ аккаунта — напр. основной курс + подарочный;
    // либо у разных людей одинаковое ФИО). Если по названию курса обращения однозначно
    // подходит один аккаунт — берём его сам; иначе спрашиваем куратора.
    if (links.length > 1) {
      const tgtCourse = data.course || readCourseTarget() || '';
      let autoPick = null;
      if (tgtCourse) {
        const scored = links.map(function (l) {
          const s = (l.courses || []).reduce(function (m, c) { return Math.max(m, courseOverlap(c, tgtCourse)); }, 0);
          return { l: l, s: s };
        }).sort(function (a, b) { return b.s - a.s; });
        if (scored[0].s >= 2 && scored[0].s > (scored[1] ? scored[1].s : 0)) autoPick = scored[0].l;
      }
      if (autoPick) {
        links = [autoPick];
        ok.push(RU.admin + ' — выбрала аккаунт по курсу обращения (у студента их ' + (r.links.length) + ')');
      } else {
        const chosen = await chooseAdminLinks(r.links, data.name || '');
        links = chosen || [];
        if (!links.length) { ok.push(RU.admin + ' — куратор выбрал не вписывать'); return; }
      }
    }

    if (!sameOmniCard(caseUrl)) return;
    if (links.length) {
      data.admin = links.map(function (l) { return l.url; });
      data.isSuper = !!r.isSuper;
      const res = fillAdminField(links);
      const kind = r.isSuper ? 'Super User' : 'карточка юзера, Super User нет';
      const many = links.length > 1 ? ', ' + links.length + ' шт — все в буфере' : '';
      if (res.ok) ok.push(RU.admin + ' (' + kind + many + ')');
      else miss.push(RU.admin + ' — ' + res.why);
      if (links.length > 1) {
        try { GM_setClipboard(data.admin.join('\n')); } catch (e) {}
      }
      return !!r.isSuper;
    } else if (r.error === 'NOAUTH') {
      miss.push(RU.admin + ' — админка не пустила (открой www.eduson.tv и залогинься, потом жми снова)');
    } else if (r.error) {
      miss.push(RU.admin + ' — ' + r.error);
    } else {
      miss.push(RU.admin + ' — студент в админке не нашёлся ни по почте, ни по amo-контакту/сделке, ни по ройстату (впиши ссылку руками)');
    }
  }

  /* ---------- даты ---------- */
  function fmtTs(ts) {
    const d = new Date(ts * 1000);
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
  }
  function plusMonthsTs(ts, months) {
    const d = new Date(ts * 1000);
    const day = d.getDate();
    d.setMonth(d.getMonth() + months);
    if (d.getDate() < day) d.setDate(0);
    return fmtTs(Math.floor(d.getTime() / 1000));
  }

  /* ---------- сроки поддержки ---------- */
  function parseSupportFromLabel(label) {
    const s = String(label || '');
    if (/нет поддержки/i.test(s)) return 0;
    let m = s.match(/(\d+)\s*мес/i);
    if (m) return parseInt(m[1], 10);
    m = s.match(/(\d+)\s*год/i);
    if (m) return parseInt(m[1], 10) * 12;
    return null;
  }

  // НОВАЯ ФУНКЦИЯ: определяем месяцы поддержки по названию курса из amo
  function getSupportMonthsForCourse(courseName) {
    const c = String(courseName || '').toLowerCase();

    // Сначала проверяем по маппингу
    for (const [regex, omniName, months] of COURSE_MAPPING) {
      if (regex.test(c)) {
        return months;
      }
    }

    // Если не нашли в маппинге, используем старую логику
    if (c.includes('собственник')) return 24;
    if (COURSE_30_DAYS_RE.test(c)) return 3; // «Нейросети за 30 дней» — 3 месяца, без года
    if ((c.includes('excel') || c.includes('таблиц')) &&
        (c.includes('про') || c.includes('pro') || c.includes('бухгалтер'))) return 3;
    return DEFAULT_SUPPORT_MONTHS;
  }

  // НОВАЯ ФУНКЦИЯ: находим название курса в OmniDesk по названию из amo
  function findOmniCourseName(amoCourseName) {
    const c = String(amoCourseName || '').toLowerCase();

    // Проверяем по маппингу
    for (const [regex, omniName, months] of COURSE_MAPPING) {
      if (regex.test(c)) {
        return omniName;
      }
    }

    // Если не нашли, возвращаем как есть (попробуем найти похожее)
    return amoCourseName;
  }

  /* ---------- разбор полей amo ---------- */
  function amoFieldValue(f, lowerName) {
    const raw = (f.values || []).map(v => v.value).filter(v => v != null && String(v).trim() !== '');
    if (!raw.length) return '';
    let v = String(raw[0]).trim();
    if (/дат|поддерж|обслуживан|окончан|конец/.test(lowerName)) {
      if (/^\d{10}$/.test(v)) {
        const d = new Date(+v * 1000);
        v = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
      } else if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
        const p = v.slice(0, 10).split('-');
        v = p[2] + '.' + p[1] + '.' + p[0];
      }
    }
    return v;
  }
  function amoFieldValues(f) {
    return (f.values || []).map(v => String(v.value).trim()).filter(v => v !== '');
  }
  function courseFieldScore(n) {
    if (/продукт для шаблон/.test(n)) return 6;
    if (/категор/.test(n)) return 5;
    if (/курс|course/.test(n) && !/номинал|бюджет|цен|стоим/.test(n)) return 3;
    if (/программ/.test(n)) return 1;
    return 0;
  }
  function readAmoFields(fields, data, contactInfo) {
    let bestCourse = '', bestCourseScore = 0;
    (fields || []).forEach(f => {
      const n = (f.field_name || '').toLowerCase();
      // служебные поля-дубли вида «Телефон контакта (тест)» — не настоящие данные клиента,
      // но попадают под тот же regex, что и «Телефон»; иногда как раз их и подхватывало
      // (кейс 653-396488: вписался обрезанный «+928025588» вместо «+992928025588»).
      if (/\(тест\)/.test(n)) return;
      const values = amoFieldValues(f);
      if (!values.length) return;
      if (contactInfo !== false) {
        if (/телефон|phone/.test(n)) {
          if (!data.phones) data.phones = [];
          values.forEach(v => {
            const clean = v.replace(/\s/g, '');
            const exists = data.phones.some(p => p.replace(/\D/g, '').slice(-10) === clean.replace(/\D/g, '').slice(-10));
            if (!exists) {
              data.phones.push(v);
            }
          });
        }
        else if (/e-?mail|почта/.test(n)) {
          if (!data.emails) data.emails = [];
          values.forEach(v => {
            const clean = v.toLowerCase().trim();
            const exists = data.emails.some(e => e.toLowerCase().trim() === clean);
            if (!exists) {
              data.emails.push(v);
            }
          });
        }
        else if (/(поддерж|обслуживан)/.test(n) && /(дат|окончан|конец)/.test(n)) {
          if (!data.support) data.support = values[0];
        }
        else if (/покуп|оплат|платеж|платёж|поступлен/.test(n) && /дат|срок/.test(n)) {
          if (!data.purchase) data.purchase = values[0];
        }
      }
      if (/roistat/.test(n)) {
        const rv = String(values[0] || '').replace(/\D/g, '');
        if (!data.roistat && rv.length >= 4) data.roistat = rv;
      }
      if (/^кластер$/.test(n) && !data.cluster && values[0]) {
        data.cluster = String(values[0]).trim();
      }
      const cs = courseFieldScore(n);
      if (cs > bestCourseScore) { bestCourse = values[0]; bestCourseScore = cs; }
    });
    if (!data.course && bestCourseScore > 0) data.course = bestCourse;
  }
  // Слить в карточку ТОЛЬКО телефоны и почты доп. контакта — когда в окне
  // «нашлось несколько человек» куратор отметил галочками сразу нескольких
  // (у одного студента бывает 2–3 карточки амо с разными почтами/телефонами).
  // Курс, поддержку и сделку берём только из основного контакта.
  function mergeContactExtras(contact, data) {
    (((contact || {}).custom_fields_values) || []).forEach(function (f) {
      const n = (f.field_name || '').toLowerCase();
      if (/\(тест\)/.test(n)) return; // см. readAmoFields — служебные поля-дубли пропускаем
      const values = amoFieldValues(f);
      if (!values.length) return;
      if (/телефон|phone/.test(n)) {
        if (!data.phones) data.phones = [];
        values.forEach(function (v) {
          const clean = v.replace(/\s/g, '');
          if (!data.phones.some(p => p.replace(/\D/g, '').slice(-10) === clean.replace(/\D/g, '').slice(-10))) data.phones.push(v);
        });
      } else if (/e-?mail|почта/.test(n)) {
        if (!data.emails) data.emails = [];
        values.forEach(function (v) {
          const clean = v.toLowerCase().trim();
          if (!data.emails.some(e => e.toLowerCase().trim() === clean)) data.emails.push(v);
        });
      }
    });
  }
  // Все сделки контакта по списку id. Раньше брали только первые 8 по одной — у студентки с 15 сделками
  // (кейс 485-168946) оплаченный «Вайб-кодинг» был 9-м, и окно выбора курса не появлялось.
  // Теперь — пачкой одним запросом (самые новые первыми, до 50); если пачкой не вышло — по одной (последние 12).
  async function fetchLeadsByIds(api, ids) {
    ids = Array.from(new Set((ids || []).filter(Boolean))).sort(function (a, b) { return b - a; }).slice(0, 50);
    if (!ids.length) return [];
    try {
      const r = await api('/api/v4/leads?limit=50&' + ids.map(function (id) { return 'filter[id][]=' + id; }).join('&'));
      const got = (((r || {})._embedded || {}).leads) || [];
      if (got.length) return got.filter(function (l) { return l && l.id; });
    } catch (e) { if (e.message === 'NOAUTH') throw e; }
    const leads = [];
    for (const lid of ids.slice(0, 12)) {
      try {
        const l = await api('/api/v4/leads/' + lid);
        if (l && l.id) leads.push(l);
      } catch (e) { if (e.message === 'NOAUTH') throw e; }
    }
    return leads;
  }
  /* ---------- закрытая (успешная) сделка ---------- */
  function isWon(l) {
    return l.status_id === 142 || (!!l.closed_at && l.status_id !== 143);
  }
  function dealCoursePreview(lead) {
    let best = '', bestScore = 0;
    (((lead || {}).custom_fields_values) || []).forEach(function (f) {
      const n = (f.field_name || '').toLowerCase();
      const values = amoFieldValues(f);
      if (!values.length) return;
      const cs = courseFieldScore(n);
      if (cs > bestScore) { best = values[0]; bestScore = cs; }
    });
    return best || String((lead && lead.name) || 'сделка');
  }
  function chooseDeal(deals) {
    return new Promise(function (resolve) {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(15,23,42,.35);padding:18px;max-width:460px;width:92%;font-family:' + HP_FONT + ';';
      // ✕ — жёсткая отмена всего заполнения
      const x = document.createElement('button');
      x.textContent = '✕';
      x.title = 'Отменить заполнение';
      x.style.cssText = 'position:absolute;top:8px;right:10px;background:none;border:none;font-size:16px;line-height:1;color:#9CA3AF;cursor:pointer;padding:4px;font-family:inherit;';
      x.onmouseenter = function () { x.style.color = '#EF4444'; };
      x.onmouseleave = function () { x.style.color = '#9CA3AF'; };
      x.onclick = function () { box.remove(); resolve('__CANCEL__'); };
      box.appendChild(x);
      const title = document.createElement('div');
      title.style.cssText = 'font-size:14px;font-weight:700;color:#111827;margin-bottom:4px;padding-right:18px;';
      title.textContent = 'У студента несколько оплаченных сделок 📚';
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:12px;color:#6B7280;margin-bottom:12px;';
      sub.textContent = 'Из какой взять курс и дату покупки?';
      box.appendChild(title);
      box.appendChild(sub);
      deals.slice(0, 6).forEach(function (l) {
        const btn = document.createElement('button');
        btn.style.cssText = 'display:block;width:100%;text-align:left;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;padding:10px 12px;margin-bottom:8px;cursor:pointer;font-size:13px;color:#111827;white-space:pre-wrap;';
        const lines = ['📚 ' + dealCoursePreview(l)];
        if (l.closed_at) lines.push('📅 куплено: ' + fmtTs(l.closed_at));
        btn.textContent = lines.join('\n');
        btn.onclick = function () { box.remove(); resolve(l); };
        box.appendChild(btn);
      });
      const cancel = document.createElement('button');
      cancel.style.cssText = 'background:none;border:none;color:#0284C7;font-size:12px;cursor:pointer;padding:4px;';
      cancel.textContent = 'Не брать курс и дату (только ФИО, почта, телефон)';
      cancel.onclick = function () { box.remove(); resolve(null); };
      box.appendChild(cancel);
      document.documentElement.appendChild(box);
    });
  }

  // В поле «AMOCRM» карточки — сделка, где ни телефон, ни почта клиента не совпали. Спрашиваем куратора:
  // 'search' — искать клиента в амо по телефону/почте с карточки, 'take' — всё же взять эту сделку, null — отмена.
  function askForeignDeal(contact, lead, seed) {
    return new Promise(function (resolve) {
      const esc = function (s) { return String(s || '').replace(/[<>&]/g, ''); };
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(15,23,42,.35);padding:18px;max-width:460px;width:92%;font-family:' + HP_FONT + ';';
      const cName = String(contact.name || '').trim() || [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim() || 'без имени';
      const who = (seed.phones[0] || seed.emails[0] || '');
      box.innerHTML = '<div style="font-size:14px;font-weight:700;color:#111827;margin-bottom:6px;">В поле «AMOCRM» похоже чужая сделка 🙀</div>' +
        '<div style="font-size:12.5px;color:#374151;line-height:1.5;margin-bottom:12px;">Сделка ' + esc(lead.id) + ' — <b>' + esc(cName) + '</b>' +
        (lead.name ? ' («' + esc(lead.name) + '»)' : '') + '.<br>Ни телефон, ни почта клиента' + (who ? ' (' + esc(who) + ')' : '') + ' с ней не совпали.</div>';
      const mk = function (txt, primary, val) {
        const b = document.createElement('button');
        b.style.cssText = 'display:block;width:100%;margin-top:8px;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;' +
          (primary ? 'background:#0284C7;color:#fff;border:1px solid #0284C7;' : 'background:#fff;color:#0F172A;border:1px solid #CBD5E1;');
        b.textContent = txt;
        b.onclick = function () { box.remove(); resolve(val); };
        box.appendChild(b);
      };
      mk('Искать клиента по телефону и почте', true, 'search');
      mk('Всё равно взять эту сделку (' + cName + ')', false, 'take');
      const cancel = document.createElement('button');
      cancel.style.cssText = 'background:none;border:none;color:#0284C7;font-size:12px;cursor:pointer;padding:6px 4px 0;display:block;margin:2px auto 0;font-family:inherit;';
      cancel.textContent = 'Отмена — ничего не вписывать';
      cancel.onclick = function () { box.remove(); resolve(null); };
      box.appendChild(cancel);
      document.documentElement.appendChild(box);
    });
  }

  // Выбор ссылок для поля «АДМИНКА»: когда после сверки по ФИО/почте осталось >1 совпадения
  // (у студента может быть несколько аккаунтов; либо ФИО у разных людей совпало). Куратор
  // отмечает галочками, какие вставлять. Возвращает массив выбранных links (может быть пустым).
  function chooseAdminLinks(links, clientName) {
    return new Promise(function (resolve) {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(15,23,42,.35);padding:18px;max-width:460px;width:92%;font-family:' + HP_FONT + ';';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:14px;font-weight:700;color:#111827;margin-bottom:4px;';
      title.textContent = 'Несколько совпадений в админке 🖥';
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:12px;color:#6B7280;margin-bottom:12px;';
      sub.textContent = 'Отметь, какие ссылки вписать в поле «АДМИНКА»' +
        (clientName ? ' (клиент: ' + clientName + ')' : '') + '.';
      box.appendChild(title);
      box.appendChild(sub);

      const cbs = [];
      links.slice(0, 10).forEach(function (l) {
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;gap:9px;align-items:flex-start;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;padding:10px 12px;margin-bottom:8px;cursor:pointer;font-size:13px;color:#111827;';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = true;
        cb.style.cssText = 'width:15px;height:15px;cursor:pointer;margin-top:1px;flex:0 0 auto;';
        cbs.push({ cb: cb, link: l });
        const txt = document.createElement('div');
        const nm = String(l.name || 'аккаунт').replace(/[<>&]/g, '');
        const crs = (l.courses && l.courses.length) ? l.courses.slice(0, 2).join(', ').replace(/[<>&]/g, '') : '';
        txt.innerHTML = '<div style="font-weight:600;">' + nm + '</div>' +
          (crs ? '<div style="font-size:11px;color:#6B7280;margin-top:2px;">📚 ' + crs + '</div>' : '') +
          '<div style="font-size:10px;color:#9CA3AF;margin-top:2px;word-break:break-all;">' +
          String(l.url).replace(/[<>&]/g, '').replace(/\?language=ru$/, '') + '</div>';
        row.appendChild(cb); row.appendChild(txt);
        box.appendChild(row);
      });

      const go = document.createElement('button');
      go.style.cssText = 'display:block;width:100%;background:' + HP_ACC + ';border:none;color:#fff;border-radius:8px;padding:10px;cursor:pointer;font-size:13px;font-weight:700;font-family:inherit;margin-top:2px;';
      go.textContent = 'Вставить отмеченные';
      go.onclick = function () {
        box.remove();
        resolve(cbs.filter(function (x) { return x.cb.checked; }).map(function (x) { return x.link; }));
      };
      box.appendChild(go);
      const skip = document.createElement('button');
      skip.style.cssText = 'background:none;border:none;color:#0284C7;font-size:12px;cursor:pointer;padding:6px 4px 0;display:block;margin:2px auto 0;font-family:inherit;';
      skip.textContent = 'Не вставлять ничего';
      skip.onclick = function () { box.remove(); resolve([]); };
      box.appendChild(skip);
      document.documentElement.appendChild(box);
    });
  }

  // Совпадает ли почта/телефон с карточки OmniDesk с полями amo-контакта.
  function seedHitsContact(seed, contact) {
    const emails = new Set((seed.emails || []).map(function (e) { return String(e).toLowerCase().trim(); }));
    const phones = new Set((seed.phones || []).map(function (p) { return String(p).replace(/\D/g, '').slice(-10); }).filter(function (p) { return p.length === 10; }));
    return (((contact || {}).custom_fields_values) || []).some(function (f) {
      const code = (f.field_code || '').toUpperCase();
      return (f.values || []).some(function (v) {
        const val = String(v.value || '');
        if (code === 'EMAIL' && emails.has(val.toLowerCase().trim())) return true;
        if (code === 'PHONE' && phones.has(val.replace(/\D/g, '').slice(-10))) return true;
        return false;
      });
    });
  }
  // amo-контакт (из карточки студента в админке) — это и есть студент, а не покупатель «для другого»?
  // Да, если ФИО совпало с карточкой OmniDesk, или совпала почта/телефон, или сравнивать не с чем.
  function amoContactIsStudent(contact, studentName, seed) {
    if (!contact || !contact.name) return false;
    if (!studentName) return true;
    return sameName(contact.name, studentName) || seedHitsContact(seed, contact);
  }

  async function courseFromNotes(leadId, api) {
    try {
      const res = await api('/api/v4/leads/' + leadId + '/notes?limit=250');
      const notes = (res && res._embedded && res._embedded.notes) || [];
      for (const n of notes) {
        const text = JSON.stringify(n.params || {});
        const m = text.match(/курс[а-яё]*[^«"“]{0,60}[«"“]([^»"”]{2,80})[»"”]/i);
        if (m) return m[1].trim();
      }
    } catch (e) { if (e.message === 'NOAUTH') throw e; }
    return '';
  }
  async function applyLeadToData(lead, data, api, override) {
    if (override) { data.course = ''; data.support = ''; data.purchaseTs = 0; }
    readAmoFields(lead.custom_fields_values, data, false);
    data.purchaseTs = data.purchaseTs || lead.closed_at || 0;
    if (!data.course && lead.id) data.course = await courseFromNotes(lead.id, api);
    // Используем новую функцию для определения поддержки
    const months = getSupportMonthsForCourse(data.course);
    if (!data.support && data.purchaseTs) {
      if (months === 0) {
        data.support = ''; // Нет поддержки
      } else {
        data.support = plusMonthsTs(data.purchaseTs, months);
      }
    }
    // Сохраняем месяцы поддержки в data для отладки
    data.supportMonths = months;
  }
  function newClientData(source) {
    return { name: '', emails: [], phones: [], course: '', support: '', purchase: '',
             purchaseTs: 0, amoLeadId: 0, amoContactId: 0, cardAmoId: '', roistat: '', cardEmails: [],
             cluster: '',
             admin: [], isSuper: false, supportMonths: 0, noPurchase: false,
             source: source, ts: Date.now() };
  }
  async function assembleDataInto(contact, data, api, warm) {
    data.amoContactId = data.amoContactId || contact.id || 0;
    data.name = data.name || String(contact.name || '').trim() ||
      [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim();
    readAmoFields(contact.custom_fields_values, data);
    if (data.course && data.purchaseTs) {
      // Если уже есть курс и дата покупки, пересчитываем поддержку
      const months = getSupportMonthsForCourse(data.course);
      if (months === 0) {
        data.support = '';
      } else {
        data.support = plusMonthsTs(data.purchaseTs, months);
      }
      data.supportMonths = months;
      return data;
    }
    const leadIds = (((contact._embedded || {}).leads) || []).map(l => l.id);
    const leads = await fetchLeadsByIds(api, leadIds);
    const wonLeads = leads.filter(isWon).sort((a, b) => (b.closed_at || 0) - (a.closed_at || 0));
    if (!wonLeads.length) {
      // Клиент ещё не покупал курс (нет сделки WIN 100%), но контакт есть.
      if (data.name || (data.emails && data.emails.length)) {
        data.noPurchase = true;
        data.course = 'не покупал';
        data.support = '';
        data.supportMonths = 0;
      }
      return data;
    }
    let useLead = wonLeads[0];
    if (wonLeads.length > 1) {
      if (warm) throw new Error('WARM_STOP'); // фоном не выбираем — окно покажем при клике
      useLead = await chooseDeal(wonLeads);
    }
    if (useLead === '__CANCEL__') throw new Error('CANCELLED');
    if (useLead) {
      data.amoLeadId = useLead.id || data.amoLeadId;
      await applyLeadToData(useLead, data, api, true);
      data.chosenDeal = { id: useLead.id, course: dealCoursePreview(useLead),
                          closed: useLead.closed_at ? fmtTs(useLead.closed_at) : '' };
    }
    return data;
  }
  /* ---------- режим 1: кнопка внутри amoCRM ---------- */
  async function collectFromAmo() {
    const m = location.pathname.match(/\/(contacts|leads)\/detail\/(\d+)/);
    if (!m) { toast('Открой карточку клиента или сделки в amoCRM', 'warn'); return; }
    const [, type, id] = m;
    const data = newClientData(location.href);
    try {
      if (type === 'contacts') {
        const c = await amoApi('/api/v4/contacts/' + id + '?with=leads');
        await assembleDataInto(c, data, amoApi);
      } else {
        const l = await amoApi('/api/v4/leads/' + id + '?with=contacts');
        const cs = (l._embedded || {}).contacts || [];
        const cid = (cs.find(c => c.is_main) || cs[0] || {}).id;
        if (cid) {
          const c = await amoApi('/api/v4/contacts/' + cid + '?with=leads');
          await assembleDataInto(c, data, amoApi);
        }
        if (isWon(l) || !data.name) await applyLeadToData(l, data, amoApi);
      }
    } catch (e) {
      console.error(TAG, 'ошибка чтения amoCRM:', e);
      toast('🙀 Не получилось прочитать amoCRM.\nНажми F12 → вкладка Console и пришли текст возле ' + TAG, 'error');
      return;
    }
    if (data.name) data.name = fioNormalize(data.name) || data.name;
    GM_setValue(STORE_KEY, data);
    console.log(TAG, 'данные:', data);
    toast(data, 'ok');
  }
  /* ---------- чтение данных клиента со страницы OmniDesk ---------- */
  // Виджет интеграции amoCRM в правой панели OmniDesk (показывает ФИО/телефон контакта
  // из сделки). Это НЕ поля карточки — если прочитать телефон отсюда, магнит решит, что он
  // «уже вписан», и не заполнит поле ТЕЛЕФОН. Исключаем этот блок при чтении карточки.
  const AMO_WIDGET_SEL = '.info_amocrm, [id^="integration_container_amocrm"], [class*="amocrm" i]';
  function readCardValueNear(patterns, kind) {
    const labs = document.querySelectorAll('label, h6, [class*="label"]');
    const results = [];
    for (const p of patterns) {
      const pl = p.toLowerCase();
      for (const lab of labs) {
        const t = (lab.textContent || '').trim().toLowerCase();
        if (!t.includes(pl)) continue;
        // пропускаем скрытые лейблы (напр. лейбл в закрытой модалке `.mfp-hide`)
        if (!lab.getClientRects().length) continue;
        // лейбл внутри виджета amoCRM — это не карточка
        if (lab.closest && lab.closest(AMO_WIDGET_SEL)) continue;
        let el = lab.parentElement;
        // не поднимаемся до <body>/<html> — иначе прочитаем весь текст страницы (чат клиента)
        for (let i = 0; i < 4 && el && el !== document.body && el !== document.documentElement; i++) {
          // поднялись до контейнера, где рядом висит виджет amoCRM — дальше текст не читаем
          if (el.querySelector && el.querySelector(AMO_WIDGET_SEL)) break;
          const text = el.innerText || '';
          if (kind === 'email') {
            const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
            if (matches) {
              matches.forEach(m => {
                if (!m.toLowerCase().endsWith('@eduson.tv') && !results.includes(m)) {
                  results.push(m);
                }
              });
            }
          } else {
            grabPhonesFromText(text).forEach(clean => {
              if (!results.includes(clean)) results.push(clean);
            });
          }
          el = el.parentElement;
        }
      }
    }
    return results;
  }
  function looksLikePhone(v) {
    if (/[a-zа-яё]/i.test(v) || v.includes('://')) return false;
    const d = v.replace(/\D/g, '');
    return d.length >= 10 && d.length <= 13;   // РФ 10–11, СНГ/зарубеж до 13 (напр. +375…)
  }
  // Телефоны из текста: РФ (+7/8) и зарубеж (+375, +380, +77, +998…). Двухступенчато:
  // кандидат по форме → отсев по числу цифр (10–13), чтобы не ловить номера обращений и id.
  function grabPhonesFromText(text) {
    const cands = String(text || '').match(/(?:\+\d{1,3}|\b8)[\s()\-–—.]{0,3}\d[\d\s()\-–—.]{6,16}\d/g) || [];
    const out = [];
    cands.forEach(function (c) {
      const d = c.replace(/\D/g, '');
      if (d.length >= 10 && d.length <= 13) {
        const clean = c.replace(/\s/g, '');
        if (out.indexOf(clean) === -1) out.push(clean);
      }
    });
    return out;
  }
  // cardOnly = true — читаем ТОЛЬКО поля карточки (для проверки «что уже вписано»).
  // Без флага дополнительно сканируем весь текст страницы (клиент мог написать почту/телефон
  // в чат) — это полезно для ПОИСКА клиента, но НЕ годится для «уже в карточке».
  function grabContactSeed(cardOnly) {
    const seed = { phones: [], emails: [] };
    const emailVals = readCardValueNear(['email-адрес', 'e-mail', 'email', 'почта'], 'email');
    const phoneVals = readCardValueNear(['телефон', 'phone'], 'phone');
    emailVals.forEach(e => { if (!seed.emails.includes(e)) seed.emails.push(e); });
    phoneVals.forEach(p => { if (!seed.phones.includes(p)) seed.phones.push(p); });
    document.querySelectorAll('input, textarea').forEach(el => {
      const v = (el.value || '').trim();
      if (!v) return;
      if (el.closest && el.closest(AMO_WIDGET_SEL)) return;   // поля виджета amoCRM — не карточка
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && !v.toLowerCase().endsWith('@eduson.tv')) {
        if (!seed.emails.includes(v)) seed.emails.push(v);
      }
      if (looksLikePhone(v)) {
        const clean = v.replace(/\s/g, '');
        if (!seed.phones.includes(clean)) seed.phones.push(clean);
      }
    });
    if (!cardOnly) {
      const text = document.body.innerText || '';
      const emailMatches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
      if (emailMatches) {
        emailMatches.forEach(m => {
          if (!m.toLowerCase().endsWith('@eduson.tv') && !seed.emails.includes(m)) {
            seed.emails.push(m);
          }
        });
      }
      grabPhonesFromText(text).forEach(clean => {
        if (!seed.phones.includes(clean)) seed.phones.push(clean);
      });
    }
    return seed;
  }
  function grabAmoIdFromPage() {
    const direct = document.querySelector('#field_-8380000');
    if (direct) {
      const m = (direct.value || '').match(/\b\d{6,10}\b/);
      if (m) return m[0];
    }
    const labs = document.querySelectorAll('label, h6, [class*="label"]');
    for (const lab of labs) {
      const t = (lab.textContent || '').trim();
      if (!/amocrm/i.test(t)) continue;
      let p = lab.parentElement;
      for (let i = 0; i < 5 && p; i++) {
        const m = (p.innerText || '').match(/\b\d{6,10}\b/);
        if (m) return m[0];
        p = p.parentElement;
      }
    }
    return '';
  }
  /* ---------- поиск клиента в амо ---------- */
  async function fetchClientById(id, seed, base, warm) {
    const api = function (path) { return gmFetch(base + path); };
    let lead = null;
    try {
      lead = await api('/api/v4/leads/' + id + '?with=contacts');
      if (!(lead && lead.id)) lead = null;
    } catch (e) { if (e.message === 'NOAUTH') throw e; }
    if (lead) {
      const refs = ((lead._embedded || {}).contacts) || [];
      const contacts = [];
      for (const ref of refs.slice(0, 5)) {
        if (!ref || !ref.id) continue;
        try {
          const c = await api('/api/v4/contacts/' + ref.id + '?with=leads');
          if (c && c.id) contacts.push(c);
        } catch (e) { if (e.message === 'NOAUTH') throw e; }
      }
      if (contacts.length) {
        contacts.forEach(function (c) { scoreCandidate(c, seed); });
        contacts.sort(function (a, b) {
          return (b._score - a._score) || ((b.updated_at || 0) - (a.updated_at || 0));
        });
      }
      // Номер сделки в поле «AMOCRM» карточки бывает чужим (кейс 252-697551: у Жолтиковой стояла сделка Гончарова).
      // Если ни один контакт сделки не совпал с телефоном/почтой клиента — не берём молча, а спрашиваем.
      if (contacts.length && (seed.phones.length || seed.emails.length) &&
          !contacts.some(function (c) { return c._matchEmail || c._matchPhone; })) {
        if (warm) throw new Error('WARM_STOP'); // фоном не решаем — спросим при клике
        const ans = await askForeignDeal(contacts[0], lead, seed);
        if (ans === 'search') { seed._foreignAmoId = true; return null; }
        if (ans !== 'take') throw new Error('CANCELLED');
      }
      let chosen = null;
      if (contacts.length === 1) {
        chosen = contacts[0];
      } else if (contacts.length > 1) {
        if (warm) throw new Error('WARM_STOP'); // фоном не выбираем — окно покажем при клике
        contacts[0]._preferred = true;
        chosen = await chooseCandidate(contacts, seed);
        if (!chosen) throw new Error('CANCELLED');
      }
      const d = newClientData(base + (chosen ? '/contacts/detail/' + chosen.id : '/leads/detail/' + lead.id));
      d.amoLeadId = lead.id || 0;
      if (chosen) d.amoContactId = chosen.id || 0;
      if (isWon(lead)) {
        const wonLeads = [lead];
        if (chosen) {
          const otherLeadIds = (((chosen._embedded || {}).leads) || []).map(l => l.id).filter(lid => lid !== lead.id);
          try { (await fetchLeadsByIds(api, otherLeadIds)).forEach(function (l) { if (isWon(l)) wonLeads.push(l); }); }
          catch (e) { /* тихо пропускаем */ }
        }
        wonLeads.sort((a, b) => (b.closed_at || 0) - (a.closed_at || 0));
        let useLead = wonLeads[0];
        if (wonLeads.length > 1) {
          if (warm) throw new Error('WARM_STOP'); // фоном не выбираем — окно покажем при клике
          useLead = await chooseDeal(wonLeads);
        }
        if (useLead === '__CANCEL__') throw new Error('CANCELLED');
        if (useLead) {
          d.amoLeadId = useLead.id || d.amoLeadId;
          await applyLeadToData(useLead, d, api, true);
          d.chosenDeal = { id: useLead.id, course: dealCoursePreview(useLead),
                           closed: useLead.closed_at ? fmtTs(useLead.closed_at) : '' };
        }
      }
      if (chosen) {
        d.name = String(chosen.name || '').trim() ||
          [chosen.first_name, chosen.last_name].filter(Boolean).join(' ').trim();
        readAmoFields(chosen.custom_fields_values, d, true);
        (chosen._mergeExtra || []).forEach(function (x) { mergeContactExtras(x, d); });
        if (contacts.length) {
          d.dealContacts = contacts.map(function (c) {
            const cEmails = [], cPhones = [];
            (c.custom_fields_values || []).forEach(f => {
              const n = (f.field_name || '').toLowerCase();
              if (/\(тест\)/.test(n)) return; // см. readAmoFields — служебные поля-дубли пропускаем
              const vals = amoFieldValues(f);
              if (/e-?mail|почта/.test(n)) vals.forEach(v => cEmails.push(v));
              if (/телефон|phone/.test(n)) vals.forEach(v => cPhones.push(v));
            });
            return { id: c.id, name: candidateName(c), emails: cEmails, phones: cPhones,
                     matchEmail: seed.emails.some(e => cEmails.some(ce => ce.toLowerCase() === e.toLowerCase())),
                     matchPhone: seed.phones.some(p => cPhones.some(cp => cp.replace(/\D/g, '').slice(-10) === p.replace(/\D/g, '').slice(-10))),
                     chosen: chosen && c.id === chosen.id };
          });
        }
      }
      return d;
    }
    try {
      const c = await api('/api/v4/contacts/' + id + '?with=leads');
      if (c && c.id) {
        const d = newClientData(base + '/contacts/detail/' + c.id);
        await assembleDataInto(c, d, api, warm);
        return d;
      }
    } catch (e) { if (e.message === 'NOAUTH') throw e; }
    return null;
  }
  /* ---------- поиск по почте/телефону ---------- */
  function scoreCandidate(c, seed) {
    let s = 0;
    c._matchEmail = false; c._matchPhone = false;
    c._hintEmails = []; c._hintPhones = [];
    (c.custom_fields_values || []).forEach(function (f) {
      const n = (f.field_name || '').toLowerCase();
      if (/\(тест\)/.test(n)) return; // см. readAmoFields — служебные поля-дубли пропускаем
      const vals = amoFieldValues(f);
      if (!vals.length) return;
      if (/e-?mail|почта/.test(n)) {
        vals.forEach(v => {
          c._hintEmails.push(v);
          if (seed.emails.some(e => e.toLowerCase() === v.toLowerCase())) c._matchEmail = true;
        });
      }
      if (/телефон|phone/.test(n)) {
        vals.forEach(v => {
          const clean = v.replace(/\D/g, '').slice(-10);
          c._hintPhones.push(v);
          if (seed.phones.some(p => p.replace(/\D/g, '').slice(-10) === clean)) c._matchPhone = true;
        });
      }
    });
    if (c._matchEmail) s += 6;
    if (c._matchPhone) s += 3;
    const name = String(c.name || '').trim() || [c.first_name, c.last_name].filter(Boolean).join(' ').trim();
    if (name) s += 1;
    if ((((c._embedded || {}).leads) || []).length) s += 1;
    c._score = s;
  }
  async function searchAmoCandidates(seed, base) {
    const queries = [];
    seed.emails.forEach(e => queries.push(e));
    seed.phones.forEach(p => {
      queries.push(p);
      const digits = p.replace(/\D/g, '');
      if (digits && digits !== p) queries.push(digits);
    });
    const byId = new Map();
    for (const q of queries) {
      let res;
      try {
        res = await gmFetch(base + '/api/v4/contacts?query=' + encodeURIComponent(q) + '&with=leads');
      } catch (e) {
        if (e.message === 'NOAUTH') throw e;
        continue;
      }
      (((res._embedded || {}).contacts) || []).forEach(function (c) {
        if (c && c.id && !byId.has(c.id)) byId.set(c.id, c);
      });
    }
    const list = Array.from(byId.values());
    list.forEach(function (c) { scoreCandidate(c, seed); });
    list.sort(function (a, b) {
      return (b._score - a._score) || ((b.updated_at || 0) - (a.updated_at || 0));
    });
    return list;
  }
  function candidateName(c) {
    return String(c.name || '').trim() ||
      [c.first_name, c.last_name].filter(Boolean).join(' ').trim() ||
      '(без имени)';
  }

  /* ---------- порядок имени: всегда «Фамилия Имя Отчество» ---------- */
  var FIO_MALE = ('александр алексей анатолий андрей антон аркадий арсений артем артур афанасий богдан ' +
    'борис вадим валентин валерий василий вениамин виктор виталий владимир владислав влад всеволод ' +
    'вячеслав геннадий георгий герман глеб григорий давид даниил данила данил денис дмитрий ' +
    'евгений егор ефим захар иван игнат игорь илья иннокентий кирилл константин кузьма лев леонид ' +
    'лука макар максим марк матвей мирон мирослав михаил моисей назар наум никита николай олег павел петр ' +
    'платон прохор родион роман ростислав руслан савва савелий святослав семен сергей спартак ' +
    'станислав степан тарас тимофей тимур тихон федор филипп фома эдуард эмиль юрий яков ян ярослав ' +
    'азамат азат айрат алан альберт амир арсен аскар ахмед батыр булат дамир ильдар ильдус ильнур ' +
    'ильшат ирек ислам иса камиль карен магомед марат мурад мурат наиль нариман нурлан рамазан рамиль ' +
    'рашид ринат рифат рустам рустем тагир тамерлан фарид хасан шамиль эльдар эрик').split(' ');
  var FIO_FEMALE = ('алена алина алиса алла анастасия ангелина анжела анна антонина алевтина валентина ' +
    'валерия варвара вера вероника виктория галина дарья диана дина ева евгения екатерина елена ' +
    'елизавета жанна зинаида зоя инна ирина карина кира кристина ксения лариса лидия лилия любовь ' +
    'людмила маргарита марина мария марьяна милана надежда наталья наталия нина оксана олеся ольга ' +
    'полина раиса регина римма светлана снежана софия софья таисия тамара татьяна ульяна элина ' +
    'эльвира юлия яна азиза айгуль айна алсу амина гузель дарина зарина зульфия камила лейла мадина ' +
    'малика сабина самира фатима эльмира юлдуз').split(' ');
  var FIO_MALE_SET = new Set(FIO_MALE);
  var FIO_NAME_SET = new Set(FIO_MALE.concat(FIO_FEMALE));

  var FIO_PARTICLE = /^(оглы|оглу|кызы|гызы|уулу|улы)$/;

  function fioLow(w) { return String(w || '').toLowerCase().replace(/ё/g, 'е'); }
  function fioIsName(w) { return FIO_NAME_SET.has(fioLow(w)); }
  function fioPatrStem(t) {
    var m = t.match(/^(.+?)(ович|евич|ьевич|ьич|ич|овна|евна|инична|ична)$/);
    if (!m) return null;
    var st = m[1];
    var known = FIO_MALE_SET.has(st) || FIO_MALE_SET.has(st + 'ий') || FIO_MALE_SET.has(st + 'й') ||
      FIO_MALE_SET.has(st + 'а') || FIO_MALE_SET.has(st + 'я') || FIO_MALE_SET.has(st.replace(/ь$/, 'ий'));
    return { suf: m[2], known: known };
  }
  // «сильное» отчество: тюркская частица или основа = известное мужское имя
  function fioStrongPatr(w) {
    var t = fioLow(w);
    if (FIO_PARTICLE.test(t)) return true;
    var s = fioPatrStem(t);
    return !!(s && s.known);
  }
  // «слабое» отчество: длинное однозначное окончание, но основу не опознали (для 3–4-словных ФИО)
  function fioWeakPatr(w) {
    var s = fioPatrStem(fioLow(w));
    return !!(s && /^(ович|евич|ьевич|овна|евна|инична|ична)$/.test(s.suf));
  }
  // Каждое слово (и каждая часть через дефис) — с большой буквы, остальное строчными:
  // «ИВАНОВ» / «иванов» / «иВАНОВ» → «Иванов», «петрова-ВОДКИНА» → «Петрова-Водкина».
  function fioCase(w) {
    return w.replace(/[А-Яа-яЁёA-Za-z]+/g, function (p) {
      return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
    });
  }

  /* ---------- ФИО латиницей → кириллицей ---------- */
  // Частые имена в латинском написании (несколько вариантов транслита) — чтобы получилось
  // «Наталья», а не «Наталиа». Остальные слова (фамилии) переводятся по буквам ниже.
  var FIO_LAT_NAMES = {
    'Александр': 'alexander aleksandr alexandr aleksander alex',
    'Алексей': 'aleksey alexey alexei aleksei aleksej alexej',
    'Анатолий': 'anatoly anatoliy anatolii', 'Андрей': 'andrey andrei andrej andrew',
    'Аркадий': 'arkady arkadiy arkadii', 'Арсений': 'arseny arseniy arsenii',
    'Артём': 'artem artyom artiom', 'Василий': 'vasily vasiliy vasilii vassily',
    'Вениамин': 'veniamin venyamin', 'Виталий': 'vitaly vitaliy vitalii',
    'Валерий': 'valery valeriy valerii', 'Вячеслав': 'vyacheslav viacheslav',
    'Геннадий': 'gennady gennadiy gennadii', 'Георгий': 'georgy georgiy georgii george',
    'Григорий': 'grigory grigoriy grigorii', 'Даниил': 'daniil daniel', 'Данила': 'danila',
    'Дмитрий': 'dmitry dmitriy dmitrii dmitrij', 'Евгений': 'evgeny evgeniy evgenii yevgeny yevgeniy eugene',
    'Егор': 'egor yegor', 'Игорь': 'igor igor\'','Иннокентий': 'innokenty innokentiy', 'Илья': 'ilya ilia ilja',
    'Матвей': 'matvey matvei', 'Михаил': 'mikhail mihail michael', 'Николай': 'nikolay nikolai nicolai',
    'Пётр': 'petr pyotr peter', 'Савелий': 'saveliy savely savelii', 'Семён': 'semen semyon semion',
    'Сергей': 'sergey sergei sergej', 'Тимофей': 'timofey timofei', 'Фёдор': 'fedor fyodor fiodor',
    'Филипп': 'filipp philipp philip', 'Юрий': 'yury yuriy yurii iurii yuri', 'Яков': 'yakov iakov',
    'Алёна': 'alena alyona aliona', 'Анастасия': 'anastasia anastasiya anastasiia',
    'Валерия': 'valeria valeriya valeriia', 'Виктория': 'victoria viktoria viktoriya viktoriia',
    'Дарья': 'darya daria dariya', 'Евгения': 'evgenia evgeniya yevgeniya eugenia',
    'Екатерина': 'ekaterina yekaterina katerina', 'Елена': 'elena yelena helen', 'Елизавета': 'elizaveta yelizaveta',
    'Ксения': 'ksenia kseniya kseniia xenia', 'Любовь': 'lyubov lubov liubov',
    'Людмила': 'lyudmila ludmila liudmila', 'Мария': 'maria mariya mariia', 'Марьяна': 'maryana mariana',
    'Наталья': 'natalya natalia natalija nataliya', 'Ольга': 'olga', 'Олеся': 'olesya olesia',
    'Софья': 'sofya sofia sophia sofiya', 'Татьяна': 'tatyana tatiana tatjana', 'Ульяна': 'ulyana uliana',
    'Юлия': 'yulia yuliya julia iuliia ulia', 'Яна': 'yana iana'
  };
  var FIO_LAT_MAP = {};
  Object.keys(FIO_LAT_NAMES).forEach(function (ru) {
    FIO_LAT_NAMES[ru].split(' ').forEach(function (l) { FIO_LAT_MAP[l] = ru; });
  });
  'ogly:оглы oglu:оглу kyzy:кызы gyzy:гызы uulu:уулу uly:улы'.split(' ').forEach(function (p) {
    FIO_LAT_MAP[p.split(':')[0]] = p.split(':')[1];
  });
  // Остальные имена словаря FIO_* — тоже ловим, если побуквенный перевод дал ровно их.
  function fioLatWord(w) {
    var low = String(w || '').toLowerCase();
    if (FIO_LAT_MAP[low]) return FIO_LAT_MAP[low];
    var s = low
      .replace(/'/g, '')
      .replace(/lsk/g, 'льsk')                                       // Kovalsky → Ковальский
      .replace(/(sk|ck|tsk|ts)(iy|ii|y|yi|ij)$/, '$1ий')            // -sky/-skiy/-skii → -ский
      .replace(/(iy|ii|yi|ij)$/, 'ий')                               // -iy/-ii → -ий
      .replace(/([aeiouy])y$/, '$1й')                                // -ey/-ay/-oy → -ей/-ай/-ой
      .replace(/([^aeiouy])y$/, '$1ий')                              // Dmitry → Дмитрий
      .replace(/([^aeiouy])yin/g, '$1ьin').replace(/([^aeiouy])(ye|yo)/g, '$1ь$2')   // Ilyin, Vasilyev, Solovyov
      .replace(/^ye/, 'е').replace(/^e/, 'е')
      .replace(/shch|sch/g, 'щ').replace(/zh/g, 'ж').replace(/kh/g, 'х').replace(/tch|ch/g, 'ч')
      .replace(/sh/g, 'ш').replace(/ts|tz/g, 'ц')
      .replace(/(yu|iu|ju)/g, 'ю').replace(/(yo|jo)/g, 'ё').replace(/ye/g, 'е')
      .replace(/(iya|ia)$/, 'ия').replace(/(ya|ja)/g, 'я')
      .replace(/([aeiouаеёиоуыэюя])y/g, '$1й').replace(/y([aeiou])/g, 'й$1')
      .replace(/x/g, 'кс').replace(/ph/g, 'ф').replace(/j/g, 'дж').replace(/w/g, 'в').replace(/q/g, 'к');
    var L = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', k: 'к', l: 'л', m: 'м',
      n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', y: 'ы', z: 'з' };
    s = s.replace(/[a-z]/g, function (c) { return L[c] || ''; });
    if (!s) return w;
    return s;
  }
  // Латинские слова ФИО → кириллица; кириллические не трогаем. «IVANOV Ivan» → «иванов иван»
  // (регистр поправит fioCase).
  function fioToCyr(raw) {
    return String(raw || '').replace(/[A-Za-z']+/g, function (w) { return fioLatWord(w); });
  }
  // Полная «чистка» ФИО: лишние пробелы, повторы слов, латиница → кириллица,
  // КАПС/строчные → «Иванов», затем порядок «Фамилия Имя Отчество».
  function fioNormalize(raw) {
    var s = String(raw || '').replace(/[\s ]+/g, ' ').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.split(' ').filter(function (w, i, a) {
      return w.toLowerCase() !== (a[i - 1] || '').toLowerCase();
    }).join(' ');
    if (/[A-Za-z]/.test(s)) s = fioToCyr(s);
    s = s.split(' ').map(fioCase).join(' ')
      .replace(/(^|\s)(Оглы|Оглу|Кызы|Гызы|Уулу|Улы)(?=\s|$)/g, function (_, a, b) { return a + b.toLowerCase(); });
    return fioOrder(s) || s;
  }
  function fioOrder(raw) {
    if (!NAME_FIO_ORDER) return raw;
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s || !/[а-яё]/i.test(s)) return raw;                 // пусто или не кириллица — не трогаем
    var toks = s.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (toks.length < 2 || toks.length > 4) return s;

    // отчество ищем только в ФИО из 3+ слов (в двух словах «-ович» — обычно фамилия)
    var patrIdx = -1;
    if (toks.length >= 3) {
      for (var i = toks.length - 1; i >= 0; i--) { if (fioStrongPatr(toks[i])) { patrIdx = i; break; } }
      if (patrIdx < 0) for (var i2 = toks.length - 1; i2 >= 0; i2--) { if (fioWeakPatr(toks[i2])) { patrIdx = i2; break; } }
    }

    var patr = '', rest = toks.slice();
    if (patrIdx >= 0) {
      patr = toks[patrIdx];
      rest.splice(patrIdx, 1);
      // тюркская частица «оглы/кызы/…» — приклеиваем к ней имя отца слева
      if (FIO_PARTICLE.test(fioLow(patr)) && patrIdx > 0) {
        patr = toks[patrIdx - 1] + ' ' + patr;
        rest.splice(patrIdx - 1, 1);
      }
    }

    var nameIdx = -1;
    for (var j = 0; j < rest.length; j++) { if (fioIsName(rest[j])) { nameIdx = j; break; } }

    var surn, given;
    if (nameIdx >= 0) {
      given = rest[nameIdx];
      var sr = rest.slice(); sr.splice(nameIdx, 1);
      surn = sr.join(' ');
    } else if (patrIdx >= 0) {
      // имя по словарю не опознали — опираемся на позицию отчества
      if (patrIdx === toks.length - 1) {          // «Фамилия… Имя Отчество»
        given = rest[rest.length - 1];
        surn = rest.slice(0, -1).join(' ');
      } else {                                    // отчество впереди/в середине → «Имя Фамилия…»
        given = rest[0];
        surn = rest.slice(1).join(' ');
      }
    } else {
      return s;                                   // 2 слова без словарного имени — не рискуем
    }
    if (!surn || !given) return s;
    var out = fioCase(surn) + ' ' + fioCase(given) + (patr ? ' ' + fioCase(patr) : '');
    out = out.replace(/(^|\s)(Оглы|Оглу|Кызы|Гызы|Уулу|Улы)(?=\s|$)/g, function (_, a, b) { return a + b.toLowerCase(); });
    return out.replace(/\s+/g, ' ').trim();
  }
  // Окно «нашлось несколько человек». ГЛАВНОЕ действие — НАЖАТЬ на того, кто наш студент
  // (его данные и пойдут в карточку). Возвращает выбранный контакт. Если у студента несколько
  // карточек в амо — куратор ставит галочку «＋ слить» у остальных, тогда их телефоны/почты
  // добавятся к выбранному (в ._mergeExtra). По умолчанию ничего не слито — так безопаснее,
  // когда на одной сделке разные люди с общей почтой.
  function chooseCandidate(candidates, seed) {
    return new Promise(function (resolve) {
      const list = candidates.slice(0, 6);
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(15,23,42,.35);padding:18px;max-width:480px;width:92%;font-family:' + HP_FONT + ';';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:14px;font-weight:700;color:#111827;margin-bottom:4px;';
      title.textContent = 'В амо нашлось несколько человек 👥';
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:12px;color:#6B7280;margin-bottom:12px;';
      const by = [...seed.emails, ...seed.phones].filter(Boolean);
      sub.textContent = 'Нажми на того, кто наш студент — его данные пойдут в карточку.' +
        (by.length ? ' В карточке Омни: ' + by.join(', ') + '.' : '') +
        ' Если у студента несколько карточек в амо — отметь «＋ слить» у остальных.';
      box.appendChild(title);
      box.appendChild(sub);

      const cbs = new Map();
      list.forEach(function (c) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;align-items:stretch;margin-bottom:8px;';

        const pick = document.createElement('button');
        pick.style.cssText = 'flex:1;text-align:left;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;padding:10px 12px;cursor:pointer;font-size:13px;color:#111827;font-family:inherit;';
        pick.onmouseenter = function () { pick.style.background = '#E0F2FE'; pick.style.borderColor = '#7DD3FC'; };
        pick.onmouseleave = function () { pick.style.background = '#F9FAFB'; pick.style.borderColor = '#E5E7EB'; };
        const hints = [];
        if (c._hintEmails && c._hintEmails.length) hints.push('✉️ ' + c._hintEmails.slice(0, 3).join(', ') + (c._hintEmails.length > 3 ? ' …' : ''));
        if (c._hintPhones && c._hintPhones.length) hints.push('📞 ' + c._hintPhones.slice(0, 2).join(', '));
        if (c._matchEmail) hints.push('😻 почта совпала');
        else if (c._matchPhone) hints.push('😻 телефон совпал');
        pick.innerHTML = '<div style="font-weight:600;">' + (c._preferred ? '⭐ ' : '') +
          String(candidateName(c)).replace(/[<>&]/g, '') + '</div>' +
          (hints.length ? '<div style="font-size:11.5px;color:#6B7280;margin-top:2px;">' + hints.join('  ·  ').replace(/[<>]/g, '') + '</div>' : '');
        pick.onclick = function () {
          c._mergeExtra = list.filter(function (x) { return x !== c && cbs.get(x) && cbs.get(x).checked; });
          box.remove();
          resolve(c);
        };

        const mlab = document.createElement('label');
        mlab.title = 'слить телефоны и почты этой карточки в выбранного студента';
        mlab.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border:1px solid #E5E7EB;border-radius:10px;padding:0 9px;cursor:pointer;font-size:9px;color:#6B7280;font-weight:700;flex:0 0 auto;';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.style.cssText = 'width:15px;height:15px;cursor:pointer;margin:0;';
        cbs.set(c, cb);
        mlab.appendChild(cb);
        mlab.appendChild(document.createTextNode('＋ слить'));

        row.appendChild(pick);
        row.appendChild(mlab);
        box.appendChild(row);
      });

      const cancel = document.createElement('button');
      cancel.style.cssText = 'background:none;border:none;color:#0284C7;font-size:12px;cursor:pointer;padding:6px 4px 0;display:block;margin:2px auto 0;font-family:inherit;';
      cancel.textContent = 'Отмена — никого не выбирать';
      cancel.onclick = function () { box.remove(); resolve(null); };
      box.appendChild(cancel);
      document.documentElement.appendChild(box);
    });
  }
  /* ---------- режим 2: кнопка в OmniDesk ---------- */
  // Данные, собранные заранее (фоном при открытии чата), чтобы клик по 🧲 вставлял мгновенно.
  let _warmData = { caseId: '', data: null, note: '', ts: 0, running: false };

  async function smartFillOmni() {
    const cid = omniCaseId();
    // Фоновый сбор по этому чату ещё идёт — подождём его (обычно пара секунд), клик будет мгновенным.
    if (_warmData.running && _warmData.caseId === cid) {
      const MR0 = iconRing('eduson-magnet-btn'); if (MR0) MR0.osc();
      for (let i = 0; i < 60 && _warmData.running && _warmData.caseId === cid; i++) {
        await new Promise(function (r) { setTimeout(r, 150); });
      }
    }
    // Есть свежий фоновый сбор — вставляем сразу, без похода в амо.
    if (_warmData.caseId === cid && _warmData.data && Date.now() - _warmData.ts < 600000) {
      const MR = iconRing('eduson-magnet-btn');
      const d = _warmData.data;
      GM_setValue(STORE_KEY, d);
      await fillInputsFromData(d, 'Нашлось в амо' + (_warmData.note ? '\n(' + _warmData.note + ')' : ''));
      if (MR) MR.done();
      return;
    }
    _admCache = new Map();
    try { await smartFillOmniInner({}); }
    catch (e) { console.error(TAG, e); const r = iconRing('eduson-magnet-btn'); if (r) r.fail(); }
    finally { _admCache = null; }
  }
  async function smartFillOmniInner(opts) {
    opts = opts || {};
    const warm = !!opts.warm;
    const base = 'https://' + AMO_SUBDOMAIN + '.amocrm.ru';
    const api = function (path) { return gmFetch(base + path); };
    const seed = grabContactSeed();
    const amoId = grabAmoIdFromPage();
    if (!warm) console.log(TAG, 'amo-номер:', amoId || '—', '| телефоны:', seed.phones, '| email:', seed.emails);
    let data = null, err = null, note = '';
    const MR = warm ? null : iconRing('eduson-magnet-btn');
    if (MR) MR.osc();
    if (amoId) {
      try { data = await fetchClientById(amoId, seed, base, warm); }
      catch (e) { err = e; }
    }
    if (!err && !data && (seed.phones.length || seed.emails.length)) {
      let candidates = [];
      try { candidates = await searchAmoCandidates(seed, base); }
      catch (e) { err = e; }
      if (!err && candidates.length) {
        let chosen = candidates[0];
        const second = candidates[1];
        // спрашиваем, если счёт близкий ИЛИ по контактам совпало сразу несколько человек
        // (бывает: на одной сделке разные люди с общей почтой — сам выбирать нельзя)
        const matchCount = candidates.filter(function (c) { return c._matchEmail || c._matchPhone; }).length;
        if (candidates.length > 1 && (matchCount > 1 || (chosen._score - (second ? second._score : 0)) < 4)) {
          if (warm) return;                 // неоднозначно — фоном не решаем, спросим при клике
          chosen = await chooseCandidate(candidates, seed);
        }
        if (chosen) {
          const d = newClientData(base + '/contacts/detail/' + chosen.id);
          try {
            await assembleDataInto(chosen, d, api, warm);
            (chosen._mergeExtra || []).forEach(function (x) { mergeContactExtras(x, d); });
            data = d;
            if (candidates.length > 1) {
              const extra = (chosen._mergeExtra || []).length;
              note = 'нашла поиском, выбрала: ' + candidateName(chosen) + (extra ? ' (+ ещё ' + extra + ' — слила почты/телефоны)' : '');
            }
          } catch (e) { err = e; }
        } else {
          if (MR) MR.hide();
          toast('Хорошо, никого не выбираю 🙂', 'info');
          return;
        }
      }
    }
    if (err) {
      if (warm) return;
      if (MR) MR.fail();
      if (err.message === 'CANCELLED') { if (MR) MR.hide(); toast('Хорошо, никого не выбираю 🙂', 'info'); return; }
      console.error(TAG, 'ошибка:', err);
      if (err.message === 'NOAUTH') {
        toast('Браузер не пустил меня в амо 😿\nОткрой амо в соседней вкладке, убедись что залогинена, и нажми магнит ещё раз.', 'warn', 12000);
      } else {
        toast('🙀 Не получилось связаться с амо: ' + err.message, 'error');
      }
      return;
    }
    // Запасной путь: оплаченной сделки в амо по контактам клиента нет.
    // Частый случай — курс купили ДРУГОМУ человеку: в амо контакт покупателя (с другой
    // почтой), а в карточке OmniDesk — обучающийся. В админке Эдюсон у обучающегося в
    // «Tracking info» есть amo_lead_id / amo_contact_id — по ним и берём сделку из амо.
    const noDealYet = !data || data.noPurchase || data.course === 'не покупал'
      || (!data.chosenDeal && !data.course);
    if (!err && noDealYet && (seed.emails.length || seed.phones.length)) {
      try {
        const adm = await findDealViaAdmin(seed, api);
        let viaAdmin = false, viaAdminOther = false;
        const studentName = (data && data.name) || omniCardStudentName() || '';
        if (adm && adm.lead) {
          // amo-контакт сделки = amo_contact_id из tracking_info карточки студента в админке.
          const leadCs = ((adm.lead._embedded || {}).contacts) || [];
          const mainRef = leadCs.find(function (c) { return c.is_main; }) || leadCs[0];
          let leadContact = null;
          if (mainRef && mainRef.id) {
            try { leadContact = await api('/api/v4/contacts/' + mainRef.id); }
            catch (e) { if (e && e.message === 'NOAUTH') throw e; }
          }
          const isStudent = amoContactIsStudent(leadContact, studentName, seed);

          if (!data) data = newClientData(base + '/leads/detail/' + adm.lead.id);
          data.noPurchase = false;
          data.course = ''; data.support = ''; data.purchaseTs = 0; data.supportMonths = 0;
          data.amoLeadId = adm.lead.id || data.amoLeadId;
          await applyLeadToData(adm.lead, data, api, true);
          data.chosenDeal = { id: adm.lead.id, course: dealCoursePreview(adm.lead),
                              closed: adm.lead.closed_at ? fmtTs(adm.lead.closed_at) : '' };
          viaAdmin = true;

          if (isStudent) {
            // amo-контакт из карточки студента в админке — это он и есть: берём ФИО/почту/телефон из amo.
            if (!data.name && leadContact.name) data.name = String(leadContact.name).trim();
            readAmoFields(leadContact.custom_fields_values, data);
            data.amoContactId = leadContact.id;
            note = (note ? note + '; ' : '') + 'нашла по amo-id из карточки студента в админке';
          } else {
            viaAdminOther = true;
          }
        } else if (adm && adm.contact) {
          const d2 = newClientData(base + '/contacts/detail/' + adm.contact.id);
          try {
            await assembleDataInto(adm.contact, d2, api, warm);
            if (!d2.noPurchase && d2.course && d2.course !== 'не покупал') {
              if (data && data.name) d2.name = data.name;
              data = d2;
              viaAdmin = true;
              if (!amoContactIsStudent(adm.contact, studentName, seed)) viaAdminOther = true;
            }
          } catch (e) { if (e && e.message === 'WARM_STOP') return; /* NOAUTH или иное — оставляем что было */ }
        }
        if (viaAdmin) {
          data.viaAdmin = true;
          if (viaAdminOther) {
            note = (note ? note + '; ' : '') + 'сделку нашла через админку Эдюсон (возможно, курс купили другому человеку)';
            // контакт в сделке — покупателя; амо-contact-id покупателя для поиска карточки
            // обучающегося не годится (ищем строго по его почте/телефону).
            data.amoContactId = 0;
            // почты/телефоны обучающегося — с карточки OmniDesk, не покупателя из сделки
            (seed.emails || []).forEach(function (e) {
              if (!/@eduson\.tv$/i.test(e) && data.emails.indexOf(e) === -1) data.emails.unshift(e);
            });
            (seed.phones || []).forEach(function (p) {
              if (data.phones.indexOf(p) === -1) data.phones.unshift(p);
            });
          }
        }
      } catch (e) { /* админка недоступна — оставляем как есть */ }
    }
    if (!data || (!data.name && !data.emails.length && !data.phones.length && !data.course && !data.support)) {
      if (warm) return;
      GM_setValue(DEBUG_KEY, { version: VER, url: location.href, amoId: amoId, seed: seed, result: 'ничего не нашлось', ts: Date.now() });
      if (MR) MR.fail();
      toast('В амо ничего не нашлось 😿', 'warn');
      return;
    }
    data.cardAmoId = seed._foreignAmoId ? '' : (amoId || '');   // чужую сделку из поля «AMOCRM» не используем и для админки
    // Почта(ы), уже вписанные в карточку OmniDesk. Нужны для поиска студента в админке,
    // когда в амо почты нет (Наталья, 03.09): «если почта указана в омни, но не в амо —
    // ищем в админке по почте из омни».
    data.cardEmails = (seed.emails || []).filter(function (e) { return e && !/@eduson\.tv$/i.test(e); });
    // Исходное имя из амо (до чистки) — чтобы знать, было ли оно латиницей.
    const amoNameRaw = data.name || '';
    if (data.name) {
      var nameFio = fioNormalize(data.name);
      if (nameFio && nameFio !== data.name) {
        note = (note ? note + '; ' : '') + 'ФИО привела в вид «Фамилия Имя Отчество»';
        data.name = nameFio;
      }
    }
    // ФИО должно быть МАКСИМАЛЬНО полное: сравниваем имя из амо с ФИО из админки Эдюсон
    // (оба уже почищены: регистр, латиница → кириллица) и берём то, где больше слов.
    // Если сделку нашли через админку (курс купили другому) — имя обучающегося берём из админки
    // (по его почте), а НЕ из контакта покупателя в сделке.
    try {
      const adminRaw = await lookupAdminFio(data, seed);
      const adminFio = adminRaw ? fioNormalize(adminRaw) : '';
      if (adminFio) {
        const useAdmin = data.viaAdmin && adminNameWords(adminFio).length >= 2;
        const better = useAdmin ? adminFio : fullerName(data.name || '', adminFio, amoNameRaw, adminRaw);
        if (better && better !== data.name) {
          note = (note ? note + '; ' : '') + (useAdmin ? 'ФИО обучающегося — из админки Эдюсон' : 'ФИО взяла из админки Эдюсон (полнее)');
          data.name = better;
        }
      }
    } catch (e) { /* админка не критична для имени */ }
    // Почты/телефона нет в амо → берём их из карточки студента в админке (из таблицы суперюзера)
    // тем же поиском, что для поля АДМИНКА. Результат кэшируется — runAdminFill его переиспользует.
    // ВАЖНО: делаем и в warm-режиме — иначе при клике магнит берёт warm-кэш без этой почты.
    if (ADMIN_LOOKUP && (!(data.emails || []).length || !(data.phones || []).length)) {
      try {
        const al = await getAdminLinks(data);
        let gotE = false, gotP = false;
        (al && al.emails || []).forEach(function (e) {
          if (e && !/@eduson\.tv$/i.test(e) && data.emails.indexOf(e) === -1) { data.emails.push(e); gotE = true; }
        });
        if (!(data.phones || []).length) (al && al.phones || []).forEach(function (p) {
          if (p && data.phones.indexOf(p) === -1) { data.phones.push(p); gotP = true; }
        });
        if (gotE || gotP) note = (note ? note + '; ' : '') + ((gotE && gotP) ? 'почту и телефон' : gotE ? 'почту' : 'телефон') + ' взяла из карточки студента в админке';
      } catch (e) { /* админка недоступна — допишет куратор */ }
    }
    GM_setValue(STORE_KEY, data);
    if (warm) {
      // Фоновый сбор при открытии чата: только запоминаем, карточку НЕ трогаем.
      const wcid = opts.caseId || omniCaseId();
      if (omniCaseId() !== wcid) return;   // куратор уже ушёл на другой чат — не кэшируем чужое
      _warmData = { caseId: wcid, data: data, note: note, ts: Date.now(), running: false };
      const wr = iconRing('eduson-magnet-btn'); if (wr) { wr.set(1); setTimeout(function () { wr.done(); }, 60); } // короткий зелёный «готово»
      return;
    }
    GM_setValue(DEBUG_KEY, { version: VER, url: location.href, amoId: amoId, seed: seed, data: data, note: note, ts: Date.now() });
    console.log(TAG, 'данные из амо:', data);
    if (MR) MR.done();
    await fillInputsFromData(data, 'Нашлось в амо' + (note ? '\n(' + note + ')' : ''));
  }

  // Фоновый прогрев при открытии чата: собираем данные для магнита и логин-линка заранее,
  // чтобы клик по кнопке срабатывал мгновенно. Карточку НЕ трогаем. Один проход по админке
  // (общий _admCache) на обе задачи. Курс/уроки прогревает свой модуль «Пинги и теги».
  const WARM_ON_LOAD = true; // фоновый прогрев данных при открытии чата (магнит/логин-линк). Выключить — false.
  let _warmedCase = '';
  // Проверка «сайдбар уже подгрузился?» читает весь текст страницы (тяжело) — а вызывается на каждое
  // изменение DOM. Поэтому: не чаще раза в 3 с и не более 10 попыток на чат (дальше — только клик магнита).
  let _warmProbeCase = '', _warmProbeTries = 0, _warmProbeAt = 0;
  async function warmUp() {
    if (!WARM_ON_LOAD || !IS_OMNI) return;
    const cid = omniCaseId();
    if (!cid || cid === _warmedCase) return;
    if (_warmProbeCase !== cid) { _warmProbeCase = cid; _warmProbeTries = 0; _warmProbeAt = 0; }
    const nowMs = Date.now();
    if (_warmProbeTries >= 10 || nowMs - _warmProbeAt < 3000) return;
    _warmProbeAt = nowMs; _warmProbeTries++;
    const seed = grabContactSeed();
    if (!seed.emails.length && !seed.phones.length && !grabAmoIdFromPage()) return; // сайдбар ещё не подгрузился
    _warmedCase = cid;
    _warmData = { caseId: cid, data: null, note: '', ts: 0, running: true };
    _admCache = new Map();
    try {
      await smartFillOmniInner({ warm: true, caseId: cid });

      // логин-линки — тем же кэшем страниц админки
      if (omniCaseId() === cid && !(_loginLinkCache.caseId === cid && _loginLinkCache.links && _loginLinkCache.links.length)) {
        let res = await lookupLoginLinks();
        if (res.error === 'ADMINKA_EMPTY') {
          const st = GM_getValue(STORE_KEY) || {};
          const amoId = grabAmoIdFromPage() || st.amoLeadId || st.amoContactId || st.cardAmoId || '';
          if (amoId) res = await lookupLoginLinksByAmoId(amoId);
        }
        const links = (res && res.links) || [];
        if (links.length && omniCaseId() === cid) {
          let ordered = links, lnote = '';
          const best = pickLoginLinkByCourse(links, readCourseTarget());
          if (best && links.length > 1) {
            best._matched = true;
            ordered = [best].concat(links.filter(function (l) { return l !== best; }));
            lnote = '★ — курс обращения; если нужен другой, бери его';
          }
          _loginLinkCache = { caseId: cid, links: ordered, note: lnote };
          const kr = iconRing('eduson-loginlink-btn'); if (kr) { kr.set(1); setTimeout(function () { kr.done(); }, 60); }
        }
      }
    } catch (e) {
      // не получилось (напр. не залогинена в амо) — молча; при клике магнита будет полный проход с сообщением
    } finally { _admCache = null; if (_warmData.caseId === cid) _warmData.running = false; }
  }

  /* ---------- заполнение формы OmniDesk ---------- */
  function isVisible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
  function controlFromLabelEl(lab) {
    let ctl = lab.control || (lab.htmlFor ? document.getElementById(lab.htmlFor) : null);
    if (ctl) return ctl;
    let p = lab.parentElement;
    for (let i = 0; i < 4 && p; i++) {
      ctl = p.querySelector('input:not([type=hidden]), textarea, select');
      if (ctl) return ctl;
      p = p.parentElement;
    }
    return null;
  }
  function findOmniInput(patterns) {
    for (const p of patterns) {
      const pl = p.toLowerCase();
      try {
        const byAttr = document.querySelector(
          'input[placeholder*="' + pl + '" i], textarea[placeholder*="' + pl + '" i], input[name*="' + pl + '" i]'
        );
        if (byAttr) return byAttr;
      } catch (e) { /*селектор не поддержался — идём дальше*/ }
      const labs = document.querySelectorAll('label, h6, [class*="label"]');
      let fallback = null;
      for (const lab of labs) {
        const t = (lab.textContent || '').trim().toLowerCase();
        if (!t.includes(pl)) continue;
        const ctl = controlFromLabelEl(lab);
        if (!ctl) continue;
        if (isVisible(ctl)) return ctl;
        if (!fallback) fallback = ctl;
      }
      if (fallback) return fallback;
    }
    return null;
  }
  function setNativeValue(el, value) {
    if (el.tagName === 'SELECT') {
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    try { el.focus(); } catch (e) {}
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    try { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true })); } catch (e) {}
    el.dispatchEvent(new Event('input', { bubbles: true }));
    try { el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); } catch (e) {}
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    el.dispatchEvent(new Event('focusout', { bubbles: true }));
  }
  function normCourse(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
  }
  // Слова-«мусор» в названиях курсов — не участвуют в сравнении.
  const COURSE_STOP = ['тариф', 'тарифа', 'тарифу', 'курс', 'курса', 'курсу', 'программа', 'программе',
    'обучение', 'обучению', 'доступ', 'для', 'при', 'под', 'the', 'and', 'пакет', 'версия', 'формат',
    'разработчик', 'разработчика', 'разработчику', 'developer'];
  // Синонимы тарифов: первая в группе — «ключ». Нужно, чтобы «Мастер» amo совпал с «Максимум» в омни и т.п.
  const TARIFF_SYN = [
    ['pro', 'про', 'профи', 'профессионал', 'профессиональный'],
    ['базовый', 'базовая', 'base', 'старт', 'стартовый', 'начальный', 'лайт', 'light', 'мини'],
    ['стандарт', 'стандартный', 'standard', 'оптимальный', 'оптимум', 'optimal'],
    ['премиум', 'премиальный', 'premium', 'vip', 'вип'],
    ['мастер', 'максимум', 'master', 'max', 'эксперт', 'экспертный', 'продвинутый', 'расширенный', 'advanced', 'ультра'],
  ];
  function tariffKey(w) {
    for (let i = 0; i < TARIFF_SYN.length; i++) if (TARIFF_SYN[i].indexOf(w) !== -1) return TARIFF_SYN[i][0];
    return null;
  }
  function courseSig(s) {
    return normCourse(s).split(' ').filter(function (w) { return w.length >= 3 && COURSE_STOP.indexOf(w) === -1; });
  }
  // Подбор варианта в выпадашке КУРС с учётом тарифа.
  // Пример: amo «Нейросети на практике: тариф PRO» → «Нейросети на практике: для себя, работы и бизнеса PRO».
  function pickCourseOption(sel, courseName) {
    const tSig = courseSig(courseName);
    if (!tSig.length) return null;
    const tSet = {}; tSig.forEach(function (w) { tSet[w] = 1; });
    const tKeys = {}; tSig.forEach(function (w) { const k = tariffKey(w); if (k) tKeys[k] = 1; });
    const tHasTariff = Object.keys(tKeys).length > 0;

    let best = null, bestScore = -1e9;
    sel.querySelectorAll('option').forEach(function (o) {
      const t = (o.textContent || '').trim();
      if (!t || t === '—' || t === '-') return;
      const oSig = courseSig(t);
      if (!oSig.length) return;
      const oSet = {}; oSig.forEach(function (w) { oSet[w] = 1; });
      let common = 0, commonReal = 0;
      tSig.forEach(function (w) { if (oSet[w]) { common++; if (!tariffKey(w)) commonReal++; } });
      // общее только по тарифному слову («Базовый», «PRO») — совпадение мнимое, пропускаем:
      // так «Data scientist: тариф Базовый» больше не цепляет «HR-менеджер. Базовый курс».
      if (commonReal === 0) return;
      // У обеих сторон есть свои значимые (не тарифные) слова, а общих меньше двух —
      // это разные курсы («Бизнес-аналитик» ≠ «Аналитик данных»), не угадываем даже при
      // совпадении тарифа. Лучше оставить поле пустым, чем подставить чужой курс.
      if (commonReal < 2) {
        const tReal = tSig.filter(function (w) { return !tariffKey(w); });
        const oReal = oSig.filter(function (w) { return !tariffKey(w); });
        const tMissing = tReal.some(function (w) { return !oSet[w]; });
        const oExtra = oReal.some(function (w) { return !tSet[w]; });
        if (tMissing && oExtra) return;
      }
      const targetCov = common / tSig.length;   // сколько слов amo нашлось в варианте
      const optCov = common / oSig.length;      // насколько вариант «про то же»

      const oKeys = {}; oSig.forEach(function (w) { const k = tariffKey(w); if (k) oKeys[k] = 1; });
      const oHasTariff = Object.keys(oKeys).length > 0;
      let tariffMatch = false;
      for (const k in tKeys) { if (oKeys[k]) tariffMatch = true; }
      const tariffClash = tHasTariff && !tariffMatch && oHasTariff;

      let score = targetCov * 70 + optCov * 20;
      if (tariffMatch) score += 25;
      if (tariffClash) score -= 45;                 // amo просит один тариф, вариант — другой
      if (!tHasTariff && oHasTariff) score -= 6;    // amo без тарифа, вариант с тарифом — лёгкий минус

      if (score > bestScore) { bestScore = score; best = o; }
    });
    return bestScore >= 45 ? best : null;
  }
  // Грубая «основа» русского слова: отрезаем частое склонение/окончание, оставляя ≥4 буквы.
  // Нужно, чтобы «командой» и «командами» считались одним словом (обе → «команд»).
  const RU_ENDINGS = ['иями', 'ами', 'ями', 'ов', 'ев', 'ей', 'ой', 'ий', 'ый', 'ая', 'яя',
    'ое', 'ее', 'ые', 'ие', 'ыми', 'ими', 'ого', 'его', 'ому', 'ему', 'ах', 'ях', 'ам', 'ям',
    'ом', 'ем', 'ью', 'ья', 'у', 'ю', 'а', 'я', 'ы', 'и', 'о', 'е', 'ь'].sort(function (a, b) { return b.length - a.length; });
  function stemRu(w) {
    if (w.length <= 4) return w;
    for (let i = 0; i < RU_ENDINGS.length; i++) {
      const e = RU_ENDINGS[i];
      if (w.length - e.length >= 4 && w.slice(-e.length) === e) return w.slice(0, -e.length);
    }
    return w;
  }
  // «Рыхлый» подбор курса: сравниваем по основам слов. Запасной вариант — вызывается, только
  // когда строгий pickCourseOption ничего не нашёл. Требуем ≥2 совпавших значимых основы
  // и высокий порог — чтобы не подставить чужой курс по одному общему слову.
  function pickCourseOptionLoose(sel, courseName) {
    const tSig = courseSig(courseName);
    if (tSig.length < 2) return null;
    const tStem = tSig.map(stemRu);
    let best = null, bestScore = -1e9;
    sel.querySelectorAll('option').forEach(function (o) {
      const t = (o.textContent || '').trim();
      if (!t || t === '—' || t === '-') return;
      const oSig = courseSig(t);
      if (oSig.length < 2) return;
      const oStemSet = {}; oSig.forEach(function (w) { oStemSet[stemRu(w)] = 1; });
      let common = 0, commonReal = 0;
      tStem.forEach(function (w, i) {
        if (oStemSet[w]) { common++; if (!tariffKey(tSig[i])) commonReal++; }
      });
      if (commonReal < 2) return;
      const score = (common / tSig.length) * 70 + (common / oSig.length) * 20;
      if (score > bestScore) { bestScore = score; best = o; }
    });
    return bestScore >= 60 ? best : null;
  }
  function fillCourseSelect(courseName) {
    const sel = document.querySelector(OMNI_FIELDS.course) || findOmniInput(LABELS.course);
    if (!sel || sel.tagName !== 'SELECT') return null;

    // Прямое точное совпадение — для служебных значений «не покупал», «без курса».
    const tgt = normCourse(courseName);
    if (tgt) {
      const exact = [].slice.call(sel.options).find(function (o) { return normCourse(o.textContent) === tgt; });
      if (exact) {
        sel.value = exact.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        sel.dispatchEvent(new Event('chosen:updated'));
        const sp = sel.parentElement.querySelector('.chosen-container .chosen-single span');
        if (sp) sp.textContent = exact.textContent.trim();
        return exact.textContent.trim();
      }
    }

    const applyOpt = function (o) {
      sel.value = o.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sel.dispatchEvent(new Event('chosen:updated'));
      const span = sel.parentElement.querySelector('.chosen-container .chosen-single span');
      if (span) span.textContent = o.textContent.trim();
      return o.textContent.trim();
    };

    // Сначала — куратором выверенный маппинг (COURSE_MAPPING): для курсов, где название в
    // амо и в омнике расходятся сильнее обычного, он точнее нечёткого подбора ниже (тот
    // иногда предпочитает вариант с бОльшим случайным пересечением слов вместо верного тарифа —
    // так было с «Excel и Google-таблицы: тариф Мастер», подбор уводил в «…для управления финансами»).
    const omniName = findOmniCourseName(courseName);
    if (omniName !== courseName) {
      const wantN = normCourse(omniName);
      const mapped = [].slice.call(sel.options).find(function (o) { return normCourse(o.textContent) === wantN; });
      if (mapped) return applyOpt(mapped);
    }

    const opt = pickCourseOption(sel, courseName);
    if (opt) return applyOpt(opt);

    // Последняя попытка: «рыхлое» сравнение по основам слов — ловит склонения
    // («Управление командой» → «Управление командами») и т.п.
    const loose = pickCourseOptionLoose(sel, courseName) ||
      (omniName !== courseName ? pickCourseOptionLoose(sel, omniName) : null);
    if (loose) return applyOpt(loose);

    return null;
  }

  // Поле «Кластер» (#field_11786) — нативный <select> с плагином Chosen, как «Курс».
  // Значение приходит из поля «Кластер» сделки в амо; вписываем опцию с тем же текстом.
  // Список амо и список OmniDesk почти совпадают дословно; несовпадающие (Подарочный,
  // Общее, Бесплатный курс, Английский язык, Косметика) — оставляем куратору.
  const CLUSTER_ALIASES = {
    'маркетинг и дизайн': 'Маркетинг',
    'дизайн': 'Маркетинг',
    'финансы и бухгалтерия': 'Финансы',
    'бухучет': 'Бухгалтерия',
    'психология': 'HR',
    'hr и психология': 'HR',
    'it и аналитика': 'IT'
  };
  function fillClusterSelect(clusterName) {
    const sel = document.querySelector(OMNI_FIELDS.cluster) || findOmniInput(LABELS.cluster);
    if (!sel || sel.tagName !== 'SELECT') return null;
    const norm = function (s) {
      return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
    };
    let want = norm(clusterName);
    if (!want || want === '—' || want === '-') return null;
    want = norm(CLUSTER_ALIASES[want] || clusterName);
    const opt = [].slice.call(sel.options).find(function (o) { return norm(o.textContent) === want; });
    if (!opt) return null;
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    sel.dispatchEvent(new Event('chosen:updated'));
    const span = sel.parentElement.querySelector('.chosen-container .chosen-single span');
    if (span) span.textContent = opt.textContent.trim();
    return opt.textContent.trim();
  }
  function setFieldById(sel, value, ruName, patterns, ok, miss) {
    let el = document.querySelector(sel);
    if (!el || !isVisible(el)) el = findOmniInput(patterns);
    if (!el) { miss.push(ruName + ' — поле на странице не нашлось'); return; }
    setNativeValue(el, value);
    if ((el.value || '').trim() === String(value).trim()) ok.push(ruName);
    else miss.push(ruName + ' — написала, но значение не прижилось');
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function getExistingValues(block) {
    const values = [];
    block.querySelectorAll('input').forEach(i => {
      if (i.type !== 'hidden' && !i.disabled && isVisible(i) && (i.value || '').trim()) {
        values.push(i.value.trim());
      }
    });
    // Уже сохранённые значения показываются текстом/чипами. Берём ТОЛЬКО то,
    // что целиком похоже на почту или телефон — не режем подписи поля по пробелам
    // (из-за этого скрипт раньше решал, что почта «уже есть», и не вписывал её).
    block.querySelectorAll('p, span, a, li, [class*="chip"], [class*="tag"], [class*="value"]').forEach(node => {
      if (node.querySelector && node.querySelector('input')) return;
      const text = (node.textContent || '').trim();
      if (!text || text.length > 100) return;
      const looksEmail = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(text);
      const looksPhone = /^\+?[\d][\d\s().-]{8,}$/.test(text);
      if ((looksEmail || looksPhone) && !values.includes(text)) values.push(text);
    });
    // Сохранённые значения OmniDesk иногда показывает в <div> (не в span/li) — их
    // перебор выше не ловит. Добираем всё похожее на почту из общего текста блока
    // (блок узкий — чат клиента сюда не попадает).
    (String(block.innerText || '').match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).forEach(function (m) {
      if (!values.includes(m)) values.push(m);
    });
    return values;
  }
  function valueExistsInBlock(block, value, isPhone) {
    const existing = getExistingValues(block);
    if (isPhone) {
      const cleanValue = value.replace(/\D/g, '').slice(-10);
      return existing.some(v => v.replace(/\D/g, '').slice(-10) === cleanValue);
    } else {
      const cleanValue = value.toLowerCase().trim();
      return existing.some(v => v.toLowerCase().trim() === cleanValue);
    }
  }
  async function addValueToAccBlock(block, value, patterns, isPhone) {
    if (valueExistsInBlock(block, value, isPhone)) {
      return { ok: true, why: 'уже есть', added: false };
    }
    const freeInputs = function (needVisible) {
      return Array.prototype.filter.call(block.querySelectorAll('input'), function (i) {
        return i.type !== 'hidden' && i.type !== 'checkbox' && !i.disabled &&
               (!needVisible || isVisible(i));
      });
    };
    let target = freeInputs(true).find(function (i) { return (i.value || '').trim() === ''; }) || null;
    if (!target) {
      const plus = block.querySelector('.additional_field.add_field, .add_field, [class*="add_field"]')
        || Array.prototype.find.call(block.querySelectorAll('a, button'), function (n) {
          const t = (n.textContent || '').trim();
          return t === '+' || /^добавить/i.test(t);
        });
      if (plus) { try { plus.click(); } catch (e) {} }
      for (let k = 0; k < 12 && !target; k++) {
        await sleep(150);
        target = freeInputs(true).find(function (i) { return (i.value || '').trim() === ''; }) || null;
      }
    }
    // последняя попытка — любое пустое поле ввода блока (вдруг «невидимость» ложная)
    if (!target) target = freeInputs(false).find(function (i) { return (i.value || '').trim() === ''; }) || null;
    if (!target) return { ok: false, why: 'строка ввода не появилась — открой блок почты, нажми «+» и повтори' };
    setNativeValue(target, value);
    await sleep(150);
    if ((target.value || '').trim() !== String(value).trim()) {
      setNativeValue(target, value);
      await sleep(150);
      if ((target.value || '').trim() !== String(value).trim()) {
        return { ok: false, why: 'написала, но значение не прижилось' };
      }
    }
    // Омни запоминает значение строки, только когда с неё «уходят» фокусом —
    // как когда вручную кликаешь на пустое поле. Делаем это по-настоящему.
    await blurAccRow(block, target);
    if ((target.value || '').trim() !== String(value).trim() &&
        !valueExistsInBlock(block, value, isPhone)) {
      return { ok: false, why: 'значение слетело после ухода с поля (сохрани почту вручную)' };
    }
    return { ok: true, why: '', added: true };
  }
  // «Уходим» с заполненной строки: ставим фокус на другую пустую строку блока
  // (или создаём её кнопкой «+») и снимаем — Омни фиксирует введённое значение.
  async function blurAccRow(block, target) {
    const emptyOther = function () {
      return Array.prototype.find.call(block.querySelectorAll('input'), function (i) {
        return i !== target && i.type !== 'hidden' && i.type !== 'checkbox' &&
               !i.disabled && isVisible(i) && (i.value || '').trim() === '';
      });
    };
    let other = emptyOther();
    if (!other) {
      const plus = block.querySelector('.additional_field.add_field, .add_field, [class*="add_field"]');
      if (plus) { try { plus.click(); } catch (e) {} await sleep(200); other = emptyOther(); }
    }
    try {
      if (other) {
        other.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        other.focus();
        other.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        other.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await sleep(120);
        other.blur();
      } else if (target.blur) { target.blur(); }
    } catch (e) {}
    try {
      target.dispatchEvent(new Event('change', { bubbles: true }));
      target.dispatchEvent(new Event('blur', { bubbles: true }));
      target.dispatchEvent(new Event('focusout', { bubbles: true }));
    } catch (e) {}
    await sleep(180);
  }
  // Запасной путь: пишем прямо в основное поле (#field_2 / #field_16),
  // если блок-«список» с заголовком найти не удалось.
  function fillAccFieldDirect(directSel, values, ruName, ok, miss) {
    let el = directSel ? document.querySelector(directSel) : null;
    if (!el) { miss.push(ruName + ' — поле на странице не нашлось'); return; }
    const val = values.join(', ');
    setNativeValue(el, val);
    if ((el.value || '').trim()) ok.push(ruName + ' (в основное поле — проверь глазами)');
    else miss.push(ruName + ' — поле на странице не нашлось');
  }
  // Поле-«теги» на Select2 (так в OmniDesk устроено поле EMAIL-АДРЕС):
  // просто вписать текст в input НЕЛЬЗЯ — Select2 хранит значения в своей модели
  // и при «Сохранить» читает именно её. Добавляем значения через API Select2,
  // выполняя код в контексте страницы (у него есть jQuery и Select2).
  function fillSelect2Field(block, values, isPhone) {
    return new Promise(function (resolve) {
      block.setAttribute('data-eduson-target', '1');
      document.documentElement.removeAttribute('data-eduson-s2-result');
      const payload = JSON.stringify({ values: values, isPhone: !!isPhone });
      // s2.onSelect({id,text}) — тот же метод, что вызывает клик по варианту
      // в выпадающем списке: создаёт «плашку», помечает поле изменённым
      // (data-b_changed) и шлёт change — только так OmniDesk сохраняет значение
      // (проверено на живой карточке: select2('data',…) НЕ сохраняется).
      const code =
        '(function(){var res={okCount:0,skipCount:0,err:null};try{' +
        'var $=window.jQuery;if(!$){res.err="нет jQuery на странице";return fin();}' +
        'var b=document.querySelector(\'[data-eduson-target="1"]\');' +
        // Ищем именно тот input, к которому реально привязан виджет Select2 (box «добавить значение»).
        // Раньше брали первый input.form-custom-field-acc — на новых карточках это уже вписанная
        // почта БЕЗ select2 → отсюда ложный S2_NO_ONSELECT. Теперь перебираем все input блока.
        'var orig=null,s2=null,cc=[].slice.call(b.querySelectorAll("input"));' +
        'for(var ci=0;ci<cc.length;ci++){try{var dd=$(cc[ci]).data("select2");if(dd&&typeof dd.onSelect==="function"){orig=cc[ci];s2=dd;break;}}catch(e0){}}' +
        'if(!orig){orig=b.querySelector("input.additional_input_field")||b.querySelector("input.select2-offscreen")||b.querySelector("input.form-custom-field-acc")||b.querySelector(\'input[name^="field_"]\');}' +
        'if(!orig){res.err="поле не найдено";return fin();}' +
        'var $o=$(orig);if(!s2)s2=$o.data("select2");' +
        'var P=' + payload + ';' +
        'var norm=function(v){return P.isPhone?String(v).replace(/\\D/g,"").slice(-10):String(v).toLowerCase().trim();};' +
        // что УЖЕ есть в поле: модель select2 + текст скрытого input + «плашки» в DOM
        'var have=[];' +
        'try{var cur=$o.select2("val");if(!Array.isArray(cur))cur=cur?[cur]:[];cur.forEach(function(v){if(v)have.push(norm(v));});}catch(e0){}' +
        'try{(orig.value||"").split(/[,;\\s]+/).forEach(function(p){p=p.trim();if(p)have.push(norm(p));});}catch(e0){}' +
        // уже вписанные значения на новых карточках лежат в отдельных input name="field_2[<id>]" —
        'try{b.querySelectorAll(\'input[name^="field_"]\').forEach(function(x){var p=(x.value||"").trim();if(p)have.push(norm(p));});}catch(e0){}' +
        'try{b.querySelectorAll(".select2-search-choice,.select2-selection__choice,li.select2-selection__choice").forEach(function(x){' +
        'var tt=(x.textContent||"").replace(/^[\\s\\u00d7\\u2715\\u2716x]+|[\\s\\u00d7\\u2715\\u2716x]+$/g,"").trim();if(tt)have.push(norm(tt));});}catch(e0){}' +
        'var toAdd=P.values.filter(function(v){return have.indexOf(norm(v))===-1;});' +
        'res.skipCount=P.values.length-toAdd.length;' +
        'if(!toAdd.length){return fin();}' +   // всё уже в карточке — это НЕ ошибка
        'if(!s2||typeof s2.onSelect!=="function"){res.err="S2_NO_ONSELECT";return fin();}' +
        'var hasCSC=s2.opts&&typeof s2.opts.createSearchChoice==="function";' +
        'toAdd.forEach(function(v){try{var ch=null;' +
        'if(hasCSC){try{ch=s2.opts.createSearchChoice.call(s2,v,[]);}catch(e0){}' +
        'if(!ch){res.err="S2_BAD_VALUE:"+v;return;}}' +
        'if(!ch)ch={id:v,text:v};' +
        's2.onSelect(ch);have.push(norm(v));res.okCount++;}catch(e2){res.err=(e2&&e2.message)||String(e2);}});' +
        // НЕ вызываем $o.trigger("change") вручную: s2.onSelect уже сам шлёт change, а OmniDesk на
        // каждый change отправляет на сервер «создать профиль почты». Два change подряд = два запроса
        // create с разницей в ~60 мс = две одинаковые почты в карточке (проверено по запросам, 10.10).
        '}catch(e){res.err=(e&&e.message)||String(e);}return fin();' +
        'function fin(){document.documentElement.setAttribute("data-eduson-s2-result",JSON.stringify(res));}})();';
      try {
        const s = document.createElement('script');
        s.textContent = code;
        document.documentElement.appendChild(s);
        s.remove();
      } catch (e) { /* инъекция не прошла — обработаем ниже */ }
      let tries = 0;
      const iv = setInterval(function () {
        const r = document.documentElement.getAttribute('data-eduson-s2-result');
        if (r || tries++ > 40) {
          clearInterval(iv);
          document.documentElement.removeAttribute('data-eduson-s2-result');
          block.removeAttribute('data-eduson-target');
          let parsed;
          try { parsed = JSON.parse(r || '{"err":"страница не ответила"}'); }
          catch (e) { parsed = { err: 'ответ страницы не разобрать' }; }
          resolve(parsed);
        }
      }, 50);
    });
  }
  // Мягкая жалоба по почте: не «ошибка», а «допиши руками» — не пугает и не зажигает красный значок.
  function s2SoftMessage(err) {
    if (err === 'S2_NO_ONSELECT') return 'впиши руками — виджет омника не даёт вписать её сам';
    if (/^S2_BAD_VALUE:/.test(err)) return 'омник не принял адрес «' + err.slice(12) + '» — проверь формат / впиши руками';
    return err;
  }
  async function fillAccFieldAsync(patterns, values, ruName, ok, miss, directSel, soft) {
    let block = null;
    document.querySelectorAll('.a17_additional_fields').forEach(function (b) {
      if (block) return;
      const h = b.querySelector('h6');
      if (h && patterns.some(function (p) { return (h.textContent || '').trim().toLowerCase().includes(p); })) block = b;
    });
    if (!block) { fillAccFieldDirect(directSel, values, ruName, ok, miss); return; }
    const isPhone = patterns.some(p => p.includes('телефон'));
    const softBucket = soft || miss;   // куда складывать «не смогла, но не страшно»

    // EMAIL и ТЕЛЕФОН в OmniDesk — поля-«теги» на Select2. Виджет инициализируется
    // при входе в режим «редактировать»; если ещё не готов — ждём и подталкиваем «+».
    // Раньше ждали только для email; OmniDesk перевёл и телефон на Select2 — и из-за
    // гонки телефон уходил в старый путь «простое поле», где в Select2 вписать нельзя,
    // → «телефон перестал добавляться». Теперь ждём Select2 для любого поля-«тегов».
    let s2 = block.querySelector('.select2-container');
    if (!s2) {
      for (let i = 0; i < 12 && !s2; i++) { await sleep(200); s2 = block.querySelector('.select2-container'); }
      if (!s2) {
        const plus = block.querySelector('.add_field');
        if (plus && isVisible(plus)) { try { plus.click(); } catch (e) {} }
        for (let i = 0; i < 12 && !s2; i++) { await sleep(200); s2 = block.querySelector('.select2-container'); }
      }
    }
    // EMAIL и другие поля-«теги» — через API Select2 (иначе не сохраняется)
    if (s2) {
      // Виджет Select2 иногда «дозревает» (появляется .select2-container, а объект $o.data('select2')
      // ещё нет) — если onSelect не готов, ждём и пробуем ещё раз, до ~4 сек.
      try { s2.scrollIntoView({ block: 'center' }); } catch (e) {}
      let r = await fillSelect2Field(block, values, isPhone);
      for (let attempt = 0; attempt < 8 && r && r.err === 'S2_NO_ONSELECT'; attempt++) {
        await sleep(500);
        r = await fillSelect2Field(block, values, isPhone);
      }
      if (r.okCount) ok.push(ruName + ' (+' + r.okCount + ' новых)');
      if (r.skipCount) ok.push(ruName + ' (' + r.skipCount + ' уже были, пропущены)');
      if (r.err) {
        if (/^S2_/.test(r.err)) softBucket.push(ruName + ' — ' + s2SoftMessage(r.err));
        else miss.push(ruName + ' — ' + r.err);
      } else if (!r.okCount && !r.skipCount) {
        // ничего не добавили и нечего было — значит всё уже в карточке
        ok.push(ruName + ' — уже в карточке');
      }
      return;
    }
    const added = [];
    const skipped = [];
    let hasError = false;
    const uniqueValues = [];
    const seenNorm = new Set();
    for (const val of values) {
      // схлопываем одинаковые значения в самом списке (иначе один адрес мог
      // вписаться дважды — оба раза проверка «есть в блоке?» проходила ДО первой записи)
      const norm = isPhone
        ? String(val).replace(/\D/g, '').slice(-10)
        : String(val).toLowerCase().trim();
      if (seenNorm.has(norm)) { skipped.push(val); continue; }
      seenNorm.add(norm);
      if (!valueExistsInBlock(block, val, isPhone)) {
        uniqueValues.push(val);
      } else {
        skipped.push(val);
      }
    }
    for (const val of uniqueValues) {
      const r = await addValueToAccBlock(block, val, patterns, isPhone);
      if (r.ok) {
        if (r.added) added.push(val);
        else skipped.push(val);
      } else {
        softBucket.push(ruName + ': ' + r.why + ' (' + val + ')');
        hasError = true;
      }
    }
    if (added.length) ok.push(ruName + ' (+' + added.length + ' новых)');
    if (skipped.length && !hasError) ok.push(ruName + ' (' + skipped.length + ' уже были, пропущены)');
    if (!added.length && !skipped.length && !hasError) {
      ok.push(ruName + ' — уже в карточке');
    }
  }
  function omniSaveButton() {
    return Array.from(document.querySelectorAll(omniUserPanel + ' .info_save')).find(isVisible);
  }

  function sameOmniCard(caseUrl) {
    return location.href.split('#')[0] === caseUrl;
  }

  async function waitForOmniCard(caseUrl, ready, maxMs) {
    const deadline = Date.now() + maxMs;
    while (sameOmniCard(caseUrl)) {
      if (ready()) return true;
      if (Date.now() >= deadline) break;
      await sleep(100);
    }
    return false;
  }

  async function readSavedOmniSuperuser(caseUrl) {
    try {
      // OmniDesk рисует «да» до завершения SaveUserData. Читаем заново с сервера.
      const response = await fetch(caseUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok || response.redirected || !sameOmniCard(caseUrl)) return null;
      const card = new DOMParser().parseFromString(await response.text(), 'text/html');
      const input = card.querySelector(omniSuperuserSelector);
      const value = card.querySelector(omniUserPanel + ' .a17_additional_fields[data-field_id="10307"] > p');
      const label = value ? value.textContent.trim() : '';
      if (/^(да|yes|[✓✔])$/i.test(label)) return true;
      if (/^(нет|no)$/i.test(label)) return false;
      if (input) return input.checked;
    } catch (e) {
      // Карточка может быть недоступна после сохранения, например при потере сессии.
    }
    return null;
  }

  async function saveOmniSuperuser(caseUrl, ok, miss) {
    const pendingSave = () => omniPage.xajax_process?.ajax_SaveUserData;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await waitForOmniCard(caseUrl, () => !pendingSave(), 12000))) {
        miss.push('СУПЕРЮЗЕР — OmniDesk ещё сохраняет карточку, проверь галочку после ответа');
        return;
      }
      if (!sameOmniCard(caseUrl)) return;
      if (attempt && !(await ensureOmniEditMode())) {
        miss.push('СУПЕРЮЗЕР — после сохранения галочки нет, открой редактирование и поставь вручную');
        return;
      }
      await waitForOmniCard(caseUrl, () => omniSaveButton() && setOmniSuperuser(), 3000);
      if (!sameOmniCard(caseUrl)) return;
      if (pendingSave()) {
        miss.push('СУПЕРЮЗЕР — карточка уже сохраняется, проверь галочку после ответа');
        return;
      }
      // Обновляем поле в том же проходе, в котором кнопка считывает весь бланк.
      const checked = editableOmniSuperuser()?.checked || setOmniSuperuser();
      if (!checked) {
        miss.push('СУПЕРЮЗЕР — галочка не поставилась, проверь поле и сохрани карточку вручную');
        return;
      }
      const save = omniSaveButton();
      if (!save) {
        miss.push('💾 кнопка «Сохранить» не нашлась — сохрани вручную');
        return;
      }
      save.click();
      const request = pendingSave();
      const xhr = request?.request;
      if (!xhr) {
        miss.push('💾 OmniDesk не начал сохранение — проверь обязательные поля карточки');
        return;
      }
      if (!(await waitForOmniCard(caseUrl, () => pendingSave() !== request, 12000))) {
        miss.push('💾 OmniDesk не подтвердил сохранение — проверь карточку после ответа');
        return;
      }
      if (request.aborted || xhr.status < 200 || xhr.status >= 300) {
        miss.push('💾 OmniDesk вернул ошибку сохранения — проверь карточку');
        return;
      }

      if (!attempt) ok.push('💾 Сохранено');
      const saved = await readSavedOmniSuperuser(caseUrl);
      if (!sameOmniCard(caseUrl)) return;
      if (saved === true) {
        ok.push('СУПЕРЮЗЕР ✓' + (attempt ? ' (после повторного сохранения)' : ''));
        return;
      }
      if (saved === null) {
        miss.push('СУПЕРЮЗЕР — не удалось подтвердить галочку по сохранённой карточке');
        return;
      }
    }
    miss.push('СУПЕРЮЗЕР — после повторного сохранения галочки нет, поставь вручную');
  }

  // Карточка клиента в OmniDesk редактируется по ссылке «редактировать»
  // (она же «Изменить»). Пока не нажата — поля скрыты, а поле EMAIL ещё
  // не превратилось в виджет Select2. Нажимаем сами, если нужно.
  async function ensureOmniEditMode() {
    if (!IS_OMNI) return true;
    if (omniSaveButton()) return true;
    const editLink = Array.prototype.find.call(
      document.querySelectorAll(omniUserPanel + ' .info_edit'),
      function (el) { return isVisible(el) && /редактир|изменить/i.test(el.textContent || ''); }
    );
    if (!editLink) return false;
    try { editLink.click(); } catch (e) {}
    for (let i = 0; i < 20 && !omniSaveButton(); i++) await sleep(150);
    await sleep(500); // дать Select2 в поле почты доинициализироваться
    return !!omniSaveButton();
  }

  // Что из data.emails / data.phones уже видно в карточке OmniDesk (чтобы не вписывать снова).
  // kind: 'email' | 'phone'. Ключи нормализованы: почта → lower+trim, телефон → последние 10 цифр.
  function cardValueSet(kind) {
    const set = new Set();
    try {
      // ТОЛЬКО поля карточки — не весь текст страницы (иначе почта/телефон из чата
      // клиента ошибочно считаются «уже вписанными», и магнит их пропускает).
      const seed = grabContactSeed(true);
      if (kind === 'phone') {
        (seed.phones || []).forEach(function (p) {
          const d = String(p).replace(/\D/g, '').slice(-10);
          if (d.length === 10) set.add(d);
        });
      } else {
        (seed.emails || []).forEach(function (e) { set.add(String(e).toLowerCase().trim()); });
      }
    } catch (e) {}
    return set;
  }
  function cardEmailSet() { return cardValueSet('email'); }

  // Глобальные переменные для хранения результатов заполнения
  let lastFillResult = { ok: [], miss: [], soft: [], data: null };
  // Адрес из амо часто приходит с «невидимками» (нулевой ширины пробел, неразрывный пробел,
  // «mailto:», скобки) — на глаз он такой же, как в карточке, но Омни и наша сверка видят
  // другую строку → адрес вписывается второй раз. Чистим до сверки.
  function cleanEmailValue(e) {
    return String(e || '')
      .replace(new RegExp("[" + [8203,8204,8205,8206,8207,8232,8233,8234,8235,8236,8237,8238,8239,8288,8289,8290,8291,8292,65279,160,173].map(function (c) { return String.fromCharCode(c); }).join("") + "]", "g"), "")
      .replace(/\s+/g, '')
      .replace(/^mailto:/i, '')
      .replace(/^[<(\[]+|[>)\],;.]+$/g, '');
  }
  let _fillRunning = false;
  async function fillInputsFromData(data, prefix) {
    // Защита от двойного запуска (двойной клик / фоновый + ручной): два прохода одновременно
    // оба видят «почты в карточке нет» и вписывают её по разу.
    if (_fillRunning) return;
    _fillRunning = true;
    try { await fillInputsFromDataInner(data, prefix); }
    finally { _fillRunning = false; }
  }
  async function fillInputsFromDataInner(data, prefix) {
    const ok = [], miss = [], soft = [];   // soft = «не смогла, но не страшно — допиши руками»
    const caseUrl = location.href.split('#')[0];
    if (data && data.emails) {
      const seenClean = new Set();
      data.emails = data.emails.map(cleanEmailValue).filter(function (e) {
        const k = e.toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || seenClean.has(k)) return false;
        seenClean.add(k); return true;
      });
    }
    // Снимок почт/телефонов, УЖЕ вписанных в карточку, снимаем ДО перехода в режим
    // «редактировать». В обычном режиме сохранённые значения показаны текстом и читаются
    // надёжно; после входа в редактирование поле почты на миг превращается в пустой
    // <input>, и раньше магнит принимал карточку за «без почты» → вписывал адрес второй
    // раз (дубль). Кейс 742-554294.
    const preCardEmails = IS_OMNI ? cardValueSet('email') : new Set();
    const preCardPhones = IS_OMNI ? cardValueSet('phone') : new Set();
    if (IS_OMNI) {
      const edit = await ensureOmniEditMode();
      if (!sameOmniCard(caseUrl)) return;
      if (!edit) miss.push('карточка не в режиме «редактировать» — нажми «редактировать» в блоке ДАННЫЕ ПОЛЬЗОВАТЕЛЯ');
    }
    let courseLabel = '';
    if (data.course) {
      courseLabel = fillCourseSelect(data.course);
      if (courseLabel) {
        ok.push(RU.course);
        // Проверяем, есть ли в названии курса указание на отсутствие поддержки
        if (/нет поддержки/i.test(courseLabel)) {
          data.support = '';
          data.supportMonths = 0;
        }
      } else {
        miss.push(RU.course + ' — не нашла похожий вариант в списке');
      }
    } else miss.push(RU.course + ' — в амо пусто');

    // КЛАСТЕР — из поля «Кластер» сделки в амо (поле в карточке добавил тимлид, #field_11786).
    if (IS_OMNI && document.querySelector(OMNI_FIELDS.cluster)) {
      if (data.cluster) {
        const clLabel = fillClusterSelect(data.cluster);
        if (clLabel) ok.push(RU.cluster);
        else soft.push(RU.cluster + ' «' + data.cluster + '» — нет в списке OmniDesk, выбери вручную');
      } else {
        soft.push(RU.cluster + ' — в амо не указан, выбери вручную');
      }
    }

    // Определяем месяцы поддержки на основе названия курса из amo
    let months = data.supportMonths !== undefined ? data.supportMonths : getSupportMonthsForCourse(data.course);
    if (months === 0) {
      // Нет поддержки — поле должно быть пустым
      data.support = '';
    } else if (!data.support && data.purchaseTs) {
      data.support = plusMonthsTs(data.purchaseTs, months);
    } else if (data.support && !data.purchaseTs) {
      // Оставляем как есть
    }

    if (!data.name) miss.push(RU.name + ' — в амо пусто');
    else setFieldById(OMNI_FIELDS.name, data.name, RU.name, LABELS.name, ok, miss);

    // Заполняем дату поддержки только если она есть
    if (data.support) {
      setFieldById(OMNI_FIELDS.support, data.support, RU.support, LABELS.support, ok, miss);
    } else if (data.noPurchase) {
      ok.push(RU.support + ' — прочерк (клиент не покупал)');
    } else {
      miss.push(RU.support + ' — поддержки нет (курс без поддержки)');
    }

    if (data.emails && data.emails.length) {
      // что уже в карточке: снимок до режима правки + то, что видно сейчас
      const onCard = new Set(preCardEmails);
      cardValueSet('email').forEach(function (e) { onCard.add(e); });
      // + не даём одному адресу (в амо он мог задвоиться с другим регистром/пробелом)
      // вписаться дважды за один проход
      const seenE = new Set();
      const freshEmails = data.emails.filter(function (e) {
        const k = String(e).toLowerCase().trim();
        if (!k || onCard.has(k) || seenE.has(k)) return false;
        seenE.add(k); return true;
      });
      if (!freshEmails.length) {
        ok.push(RU.email + ' — уже в карточке');
      } else {
        await fillAccFieldAsync(['email', 'почта'], freshEmails, RU.email, ok, miss, OMNI_FIELDS.email, soft);
      }
    } else {
      miss.push(RU.email + ' — в амо пусто');
    }
    if (data.phones && data.phones.length) {
      const onCardP = new Set(preCardPhones);
      cardValueSet('phone').forEach(function (p) { onCardP.add(p); });
      const seenP = new Set();
      const freshPhones = data.phones.filter(function (p) {
        const k = String(p).replace(/\D/g, '').slice(-10);
        if (k.length < 7) return true;           // не похоже на телефон — не трогаем
        if (onCardP.has(k) || seenP.has(k)) return false;
        seenP.add(k); return true;
      });
      if (!freshPhones.length) {
        ok.push(RU.phone + ' — уже в карточке');
      } else {
        await fillAccFieldAsync(['телефон', 'phone'], freshPhones, RU.phone, ok, miss, OMNI_FIELDS.phone, soft);
      }
    } else {
      miss.push(RU.phone + ' — в амо пусто');
    }
    // АДМИНКА + галочка СУПЕРЮЗЕР — пропускаем, если клиент ещё не покупал курс.
    let shouldSetSuperuser = false;
    if (data.noPurchase) {
      ok.push(RU.admin + ' + СУПЕРЮЗЕР — пропущено (клиент не покупал)');
    } else {
      shouldSetSuperuser = await runAdminFill(data, ok, miss, caseUrl);
    }
    if (!sameOmniCard(caseUrl)) return;
    if (IS_OMNI && shouldSetSuperuser) {
      try { await saveOmniSuperuser(caseUrl, ok, miss); }
      catch (e) { miss.push('СУПЕРЮЗЕР — не удалось сохранить галочку: ' + ((e && e.message) || e)); }
    } else if (ok.length) {
      await sleep(400);
      if (!sameOmniCard(caseUrl)) return;
      const save = omniSaveButton();
      if (save) {
        save.click();
        ok.push('💾 Сохранено');
      } else miss.push('💾 кнопка «Сохранить» не нашлась — сохрани вручную');
    }
    if (!sameOmniCard(caseUrl)) return;
    // Если почта не вписалась сама (виджет OmniDesk) — кладём её в буфер, чтобы куратор просто вставил.
    if (soft.some(function (s) { return /email/i.test(s); }) && data.emails && data.emails.length) {
      try { GM_setClipboard(data.emails.join(', ')); soft.push('почта скопирована в буфер — вставь в поле EMAIL (Ctrl+V)'); } catch (e) {}
    }
    // Сохраняем результат
    lastFillResult = { ok, miss, soft, data };
    // Дописываем результат заполнения в отчёт («Отчёт»), чтобы было видно,
    // что именно и почему не вписалось.
    try {
      const prev = GM_getValue(DEBUG_KEY) || {};
      prev.version = VER;
      prev.fill = { ok: ok.slice(), miss: miss.slice(), soft: soft.slice(), at: new Date().toISOString(), url: location.href };
      GM_setValue(DEBUG_KEY, prev);
    } catch (e) {}
    // Красный значок — только на настоящие ошибки (soft туда не идёт).
    updateErrorIcon(miss, ok);
    // Короткое сообщение. Подробности — по кнопке «Отчёт» в панели.
    const filledCount = ok.filter(function (s) { return !/^💾/.test(s); }).length;
    const softTail = soft.length ? '\n✍️ ' + soft.join('; ') : '';
    if (!ok.length) {
      toast('🙀 Ничего не заполнилось.\nКарточка в режиме «редактировать»?\n🐾 нажми сюда — покажу подробности', 'error', 10000, showFillReport);
    } else if (miss.length) {
      toast('🙀 Заполнено, но ' + miss.length + ' не вышло.\n🐾 нажми сюда — покажу подробности', 'warn', 9000, showFillReport);
    } else if (soft.length) {
      toast('😻 Готово и сохранено (' + filledCount + ' полей).' + softTail, 'ok', 8000, showFillReport);
    } else {
      toast('😻 Готово и сохранено (' + filledCount + ' полей).', 'ok', 4000);
    }
  }
  // Подробный отчёт по последнему заполнению — по кнопке «Отчёт».
  function showFillReport() {
    const R = lastFillResult;
    if (!R || (!R.ok.length && !R.miss.length)) {
      toast('Пока нечего показывать — сначала нажми «Заполнить».', 'warn');
      return;
    }
    const d = R.data || {};
    const lines = [
      d.name && '👤 ' + d.name,
      d.emails && d.emails.length && '✉️ ' + d.emails.join(', '),
      d.phones && d.phones.length && '📞 ' + d.phones.join(', '),
      d.course && '📚 ' + d.course,
      d.purchaseTs && '🧾 покупка: ' + fmtTs(d.purchaseTs),
      d.support && '📅 поддержка до ' + d.support,
      d.admin && d.admin.length && '🖥 ' + d.admin.join('  '),
      '— — —',
      '😻 ' + (R.ok.length ? R.ok.join(', ') : '—'),
      (R.soft && R.soft.length) ? '🐾 впиши руками: ' + R.soft.join(', ') : null,
      R.miss.length ? '😿 ' + R.miss.join(', ') : null,
    ].filter(Boolean).join('\n');
    toast(lines, R.miss.length ? 'warn' : 'ok', 20000);
    try { GM_setClipboard(JSON.stringify(GM_getValue(DEBUG_KEY) || {}, null, 2)); } catch (e) {}
  }
  function insertStored() {
    const d = GM_getValue(STORE_KEY);
    if (!d) { toast('Пока ничего не скопировано.\nНажми «Заполнить из амо» или кнопку в амо.', 'warn'); return; }
    fillInputsFromData(d, 'Вставляю скопированное');
  }
  async function fillAdminOnly() {
    const d = GM_getValue(STORE_KEY);
    if (!d) { toast('Сначала нажми «Заполнить из амо».', 'warn'); return; }
    toast('Ищу ссылку в админке Эдюсона…', 'info', 6000);
    const ok = [], miss = [];
    const caseUrl = location.href.split('#')[0];
    const shouldSetSuperuser = await runAdminFill(d, ok, miss, caseUrl);
    if (!sameOmniCard(caseUrl)) return;
    if (shouldSetSuperuser) {
      if (setOmniSuperuser()) ok.push('СУПЕРЮЗЕР ✓');
      else miss.push('СУПЕРЮЗЕР — галочка не поставилась');
    }
    GM_setValue(STORE_KEY, d);
    updateErrorIcon(miss, ok);
    toast('АДМИНКА:\n' +
      (d.admin && d.admin.length ? d.admin.join('\n') + '\n— — —\n' : '') +
      (ok.length ? '😻 ' + ok.join(', ') : '') +
      (miss.length ? (ok.length ? '\n' : '') + '😿 ' + miss.join(', ') : ''),
      ok.length && !miss.length ? 'ok' : (ok.length ? 'warn' : 'error'), 12000);
  }
  /* ---------- отладка и вспомогательные кнопки ---------- */
  function dumpOmniFields() {
    const out = [];
    document.querySelectorAll('input, textarea, select').forEach(el => {
      if (el.type === 'hidden' || !isVisible(el)) return;
      let label = '';
      const lab = el.closest('label') || (el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null);
      if (lab) label = (lab.textContent || '').trim();
      if (!label) {
        const wrap = el.closest('.a17_additional_fields, .form-group, .field, [class*="field"], [class*="group"]');
        const wl = wrap && wrap.querySelector('h6, label, [class*="label"]');
        if (wl) label = (wl.textContent || '').trim();
      }
      out.push({
        label: label,
        placeholder: el.placeholder || '',
        name: el.name || '',
        id: el.id || '',
        type: el.type || el.tagName.toLowerCase(),
      });
    });
    const json = JSON.stringify(out, null, 2);
    console.log(TAG, 'поля формы OmniDesk:', json);
    try {
      GM_setClipboard(json);
      toast('Список полей формы скопирован в буфер обмена.', 'ok');
    } catch (e) {
      toast('Список полей выведен в консоль (F12 → Console).', 'warn');
    }
  }
  function showStored() {
    const d = GM_getValue(STORE_KEY);
    if (!d) { toast('Копилка пустая.', 'warn'); return; }
    toast('Сохранено ' + new Date(d.ts).toLocaleString('ru-RU') + ':\n' + [
      d.name    && '👤 ' + d.name,
      d.emails && d.emails.length && '✉️ ' + d.emails.join(', '),
      d.phones && d.phones.length && '📞 ' + d.phones.join(', '),
      d.course  && '📚 ' + d.course,
      d.support && '📅 ' + d.support,
    ].filter(Boolean).join('\n'), 'info');
  }
  function openAmoSearch() {
    const seed = grabContactSeed();
    const d = GM_getValue(STORE_KEY);
    const phones = (d && d.phones) || seed.phones || [];
    const emails = (d && d.emails) || seed.emails || [];
    const term = phones[0] || emails[0] || '';
    if (!term) { toast('Не нашла телефон/email на странице.', 'warn'); return; }
    window.open('https://' + AMO_SUBDOMAIN + '.amocrm.ru/contacts/list/?term=' + encodeURIComponent(term), '_blank');
  }
  function copyReport() {
    const dbg = GM_getValue(DEBUG_KEY);
    if (!dbg) { toast('Пока нечего показывать.', 'warn'); return; }
    const text = JSON.stringify(dbg, null, 2);
    console.log(TAG, 'отчёт:', text);
    try {
      GM_setClipboard(text);
      toast('Отчёт скопирован в буфер обмена. 💜', 'ok');
    } catch (e) {
      toast('Отчёт выведен в консоль (F12 → Console).', 'warn');
    }
  }
  /* ---------- интерфейс ---------- */
  // Функция для обновления значка ошибки
  function updateErrorIcon(miss, ok) {
    const errorIcon = document.getElementById('eduson-error-icon');
    const dropdown = document.getElementById('eduson-error-dropdown');
    if (!errorIcon || !dropdown) return;
    const hasErrors = miss && miss.length > 0;
    const hasWarnings = ok && ok.length > 0 && hasErrors;
    if (hasErrors) {
      errorIcon.style.display = 'flex';
      errorIcon.style.background = hasWarnings ? '#F59E0B' : '#EF4444';
      errorIcon.textContent = '🙀';
      // Обновляем содержимое выпадающего списка
      dropdown.innerHTML = '';
      // Добавляем заголовок
      const header = document.createElement('div');
      header.style.cssText = 'padding: 8px 12px; font-weight: 700; color: #111827; border-bottom: 1px solid #E5E7EB;';
      header.textContent = '📋 Результат заполнения';
      dropdown.appendChild(header);
      // Добавляем успешные поля
      if (ok && ok.length) {
        const okDiv = document.createElement('div');
        okDiv.style.cssText = 'padding: 6px 12px; color: #16A34A; border-bottom: 1px solid #E5E7EB;';
        okDiv.textContent = '😻 ' + ok.join(' • ');
        dropdown.appendChild(okDiv);
      }
      // Добавляем ошибки
      const missDiv = document.createElement('div');
      missDiv.style.cssText = 'padding: 6px 12px; color: #DC2626;';
      missDiv.textContent = '😿 ' + miss.join(' • ');
      dropdown.appendChild(missDiv);
      // Добавляем кнопку копирования отчета
      const reportBtn = document.createElement('button');
      reportBtn.textContent = 'Скопировать отчёт';
      reportBtn.style.cssText = 'width:100%;margin-top:6px;padding:7px;background:#F3F4F6;border:1px solid #E5E7EB;border-radius:8px;cursor:pointer;font-size:11px;font-weight:700;color:#4B5563;font-family:' + HP_FONT + ';';
      reportBtn.onclick = function(e) {
        e.stopPropagation();
        copyReport();
      };
      dropdown.appendChild(reportBtn);
    } else {
      errorIcon.style.display = 'none';
    }
  }
  function showErrorDropdown() {
    const dropdown = document.getElementById('eduson-error-dropdown');
    if (!dropdown) return;
    dropdown.style.display = dropdown.style.display === 'block' ? 'none' : 'block';
  }
  function hideErrorDropdown() {
    const dropdown = document.getElementById('eduson-error-dropdown');
    if (dropdown) dropdown.style.display = 'none';
  }
  // Функция для проверки наличия карточки на странице
  function isCardPage() {
    // Проверяем наличие полей формы
    const hasFields = document.querySelector(OMNI_FIELDS.name) ||
                      document.querySelector(OMNI_FIELDS.email) ||
                      document.querySelector(OMNI_FIELDS.phone) ||
                      document.querySelector(OMNI_FIELDS.course) ||
                      document.querySelector(OMNI_FIELDS.support);
    return !!hasFields;
  }
  function ensurePanel() {
    // В amoCRM панель-«окошко» больше не показываем — всё делает кнопка-магнит в OmniDesk.
    if (IS_AMO) {
      const exAmo = document.getElementById('eduson-helper-panel');
      if (exAmo) exAmo.remove();
      return;
    }
    // Проверяем, что это страница с карточкой (только для OmniDesk)
    if (IS_OMNI && !isCardPage()) {
      // Удаляем панель, если она есть
      const existing = document.getElementById('eduson-helper-panel');
      if (existing) existing.remove();
      return;
    }
    if (document.getElementById('eduson-helper-panel')) return;
    const wrap = document.createElement('div');
    wrap.id = 'eduson-helper-panel';
    // Стиль — в гамме Возврат-мастера: белый фон, светло-серая рамка, округлый шрифт.
    wrap.style.cssText = 'position:fixed;z-index:2147483646;display:flex;flex-direction:column;gap:6px;background:#fff;padding:10px 13px;border:1px solid #E5E7EB;border-radius:16px;box-shadow:0 12px 36px rgba(15,23,42,.22);cursor:move;user-select:none;min-width:220px;max-width:96vw;font-family:' + HP_FONT + ';';
    // Округлый шрифт Nunito (если CSP не пустит — просто фолбэк)
    if (!document.getElementById('eduson-hp-font')) {
      try {
        const lf = document.createElement('link');
        lf.id = 'eduson-hp-font';
        lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap';
        document.head.appendChild(lf);
      } catch (e) {}
    }
    // Позиция: по умолчанию — сразу под кружком сверху по центру; иначе — куда перетащили.
    if (panelPosition.x != null && panelPosition.y != null) {
      wrap.style.left = panelPosition.x + 'px';
      wrap.style.top = panelPosition.y + 'px';
    } else {
      wrap.style.left = '50%';
      wrap.style.top = '44px';
      wrap.style.transform = 'translateX(-50%)';
    }
    // В OmniDesk панель ВСЕГДА спрятана при загрузке страницы —
    // открывается только кликом по кружку 📋 сверху экрана.
    if (IS_OMNI) wrap.style.display = 'none';
    // Заголовок с крестиком
    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;width:100%;margin-bottom:4px;';
    const title = document.createElement('span');
    title.textContent = 'Eduson Helper';
    title.style.cssText = 'font-size:11px;font-weight:800;color:' + HP_ACC + ';letter-spacing:.2px;';
    header.appendChild(title);
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = 'background:none;border:none;color:#6B7280;cursor:pointer;font-size:14px;padding:0 4px;line-height:1;';
    closeBtn.onclick = function(e) {
      e.stopPropagation();
      wrap.style.display = 'none';
    };
    closeBtn.onmouseenter = function() { this.style.color = '#DC2626'; };
    closeBtn.onmouseleave = function() { this.style.color = '#6B7280'; };
    header.appendChild(closeBtn);
    wrap.appendChild(header);
    // Основная строка с кнопкой и значком ошибки
    const mainRow = document.createElement('div');
    mainRow.style.cssText = 'display:flex;align-items:center;gap:6px;width:100%;flex-wrap:wrap;';
    const mainBtn = mkBtn(IS_AMO ? 'Скопировать' : 'Заполнить', true);
    mainBtn.style.cursor = 'pointer';
    mainBtn.onclick = function(e) {
      e.stopPropagation();
      if (IS_AMO) collectFromAmo();
      else smartFillOmni();
    };
    mainRow.appendChild(mainBtn);
    if (IS_OMNI) {
      // Кнопка «В амо» — сразу правее «Заполнить», в той же строке
      const bAmo = mkBtn('🔎 В амо');
      bAmo.style.padding = '4px 8px';
      bAmo.style.fontSize = '10px';
      bAmo.style.cursor = 'pointer';
      bAmo.onclick = function(e) { e.stopPropagation(); openAmoSearch(); };
      mainRow.appendChild(bAmo);
      // Кнопка «Отчёт» — подробности по последнему заполнению (по требованию)
      const bReport = mkBtn('Отчёт');
      bReport.style.padding = '4px 8px';
      bReport.style.fontSize = '10px';
      bReport.style.cursor = 'pointer';
      bReport.title = 'Показать подробный отчёт по последнему заполнению (и скопировать его в буфер)';
      bReport.onclick = function(e) { e.stopPropagation(); showFillReport(); };
      mainRow.appendChild(bReport);
    }
    if (IS_OMNI) {
      // Значок ошибки (изначально скрыт)
      const errorIcon = document.createElement('div');
      errorIcon.id = 'eduson-error-icon';
      errorIcon.style.cssText = 'display:none;width:28px;height:28px;border-radius:50%;background:#EF4444;color:#fff;align-items:center;justify-content:center;font-size:14px;cursor:pointer;font-weight:700;flex-shrink:0;box-shadow:0 2px 8px rgba(239,68,68,0.3);';
      errorIcon.textContent = '🙀';
      errorIcon.onclick = function(e) {
        e.stopPropagation();
        showErrorDropdown();
      };
      mainRow.appendChild(errorIcon);
      // Выпадающий список ошибок
      const dropdown = document.createElement('div');
      dropdown.id = 'eduson-error-dropdown';
      dropdown.style.cssText = 'display:none;position:absolute;top:calc(100% + 8px);right:0;min-width:280px;max-width:400px;background:#fff;border-radius:14px;box-shadow:0 12px 36px rgba(15,23,42,.2);border:1px solid #E5E7EB;padding:4px 0;z-index:2147483647;font-size:12px;line-height:1.6;color:#111827;max-height:300px;overflow-y:auto;font-family:' + HP_FONT + ';';
      dropdown.onclick = function(e) {
        e.stopPropagation();
      };
      mainRow.appendChild(dropdown);
      mainRow.style.position = 'relative';
    }
    wrap.appendChild(mainRow);
    // Добавляем обработчики для перетаскивания
    wrap.addEventListener('mousedown', function(e) {
      if (e.target.closest('button') || e.target.closest('#eduson-error-dropdown')) return;
      isDragging = true;
      const rect = wrap.getBoundingClientRect();
      dragOffsetX = e.clientX - rect.left;
      dragOffsetY = e.clientY - rect.top;
      wrap.style.cursor = 'grabbing';
    });
    document.addEventListener('mousemove', function(e) {
      if (!isDragging) return;
      let x = e.clientX - dragOffsetX;
      let y = e.clientY - dragOffsetY;
      x = Math.max(0, Math.min(window.innerWidth - wrap.offsetWidth, x));
      y = Math.max(0, Math.min(window.innerHeight - wrap.offsetHeight, y));
      wrap.style.left = x + 'px';
      wrap.style.top = y + 'px';
      wrap.style.transform = 'none';
      panelPosition.x = x;
      panelPosition.y = y;
    });
    document.addEventListener('mouseup', function() {
      if (isDragging) {
        isDragging = false;
        wrap.style.cursor = 'move';
        // Сохраняем позицию
        try {
          GM_setValue('helperPanelPos', JSON.stringify(panelPosition));
        } catch (e) {}
      }
    });
    document.documentElement.appendChild(wrap);
    // Закрываем выпадающий список при клике вне него
    document.addEventListener('click', function(e) {
      const dropdown = document.getElementById('eduson-error-dropdown');
      const icon = document.getElementById('eduson-error-icon');
      if (dropdown && icon && !dropdown.contains(e.target) && !icon.contains(e.target)) {
        dropdown.style.display = 'none';
      }
    });
  }
  // Белый кружок 📋 — сверху экрана, слева вплотную к воронке 🌀 «Возврат-мастера».
  // По клику показывает/прячет панель хэлпера.
  // Кружок 📋 сверху экрана убран (v0.35) — его роль взяла кнопка-магнит
  // в шапке кейса: клик = заполнить, правый клик = панель с отчётом.
  function removeHelperBadge() {
    const ex = document.getElementById('eduson-helper-badge');
    if (ex) ex.remove();
  }

  // Кнопка-магнит в шапке кейса OmniDesk — в левой части, с отступом от статуса «Закрытое».
  // Белый квадрат (слегка закруглён) + серый магнит, крупнее родных иконок, чтобы бросался в глаза.
  // Клик — «притянуть» данные из амо и заполнить карточку (= «Заполнить»).
  // Правый клик — открыть/закрыть панель (отчёт, «🔎 В амо», ручная вставка).
  const MAGNET_SVG =
    '<svg viewBox="-1.6 4.8 19.9 22.4" width="20" height="20" xmlns="http://www.w3.org/2000/svg" ' +
    'style="display:block;fill:#6B7280;transition:fill .15s;">' +
    '<path d="M3.68 10.6h-2.76c-0.48 0-0.84-0.36-0.84-0.84v-2.68c0-0.48 0.36-0.84 0.84-0.84h2.76c0.48 0 0.84 0.36 0.84 0.84v2.68c0 0.44-0.36 0.84-0.84 0.84zM1.76 8.92h1.12v-1h-1.12v1zM15.8 10.6h-2.76c-0.48 0-0.84-0.36-0.84-0.84v-2.68c0-0.48 0.36-0.84 0.84-0.84h2.76c0.48 0 0.84 0.36 0.84 0.84v2.68c0 0.44-0.36 0.84-0.84 0.84zM13.88 8.92h1.12v-1h-1.12v1zM8.36 25.76c-2.32 0-4.2-0.8-5.6-2.36-3.4-3.8-2.72-10.84-2.68-11.12 0.040-0.44 0.4-0.76 0.84-0.76h2.76c0.24 0 0.44 0.080 0.6 0.28 0.16 0.16 0.24 0.4 0.24 0.64-0.080 1.56 0.040 6.040 1.76 7.92 0.56 0.56 1.2 0.84 2 0.84h0.12c0.8 0 1.44-0.28 2-0.84 1.76-1.88 1.88-6.36 1.76-7.92 0-0.24 0.080-0.44 0.24-0.64s0.4-0.28 0.6-0.28h2.76c0.44 0 0.8 0.32 0.84 0.76 0.040 0.28 0.72 7.32-2.68 11.12-1.36 1.56-3.24 2.36-5.56 2.36zM1.72 13.2c-0.080 1.8 0 6.52 2.32 9.080 1.080 1.2 2.52 1.8 4.36 1.8s3.28-0.6 4.36-1.8c2.32-2.6 2.4-7.28 2.32-9.080h-1.12c0 1.84-0.2 6.080-2.24 8.28-0.88 0.92-1.96 1.4-3.2 1.4h-0.12c-1.28 0-2.36-0.48-3.2-1.4-2.16-2.2-2.36-6.44-2.36-8.28 0 0-1.12 0-1.12 0z"></path></svg>';

  // Иконка-ключ для кнопки логин-линка (svgrepo, перекрашиваем в серый).
  const KEY_SVG =
    '<svg viewBox="0 0 32 32" width="25" height="25" xmlns="http://www.w3.org/2000/svg" ' +
    'style="display:block;fill:#6B7280;transition:fill .15s;">' +
    '<path d="M20.491 0c-4.971 0-9 4.036-9 9.015 0 2.232 0.813 4.27 2.155 5.844-0.276-0.017-0.557 0.076-0.768 0.287l-10.075 10.137c-0.39 0.39-0.39 1.024 0 1.414 0.007 0.008 0.016 0.012 0.024 0.020 0.002 0.003 0.004 0.006 0.006 0.008l4.904 4.997c0.39 0.39 1.024 0.39 1.414 0s0.39-1.024 0-1.414l-4.234-4.314 2.578-2.594 4.242 4.322c0.39 0.39 1.024 0.39 1.414 0s0.39-1.024 0-1.414l-4.245-4.326 5.387-5.421c0.209-0.209 0.302-0.485 0.288-0.758 1.582 1.384 3.646 2.229 5.912 2.229 4.971 0 9-4.036 9-9.015s-4.029-9.015-9-9.015zM20.49 16c-3.852 0-7-3.133-7-7s3.148-7 7-7 7 3.133 7 7c0 3.867-3.148 7-7 7z"></path></svg>';

  // Компактное окошко-дропдаун из кнопки-ключа. Каждая строка — настоящая ссылка:
  // ЛКМ = скопировать, ПКМ = родное меню браузера → «Открыть в инкогнито». Сам ничего не открывает.
  function showLoginLinks(links, note) {
    const old = document.getElementById('eduson-loginlink-box');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'eduson-loginlink-box';
    box.dataset.caseId = omniCaseId();
    box.style.cssText = 'position:fixed;z-index:2147483647;width:280px;max-width:92vw;background:#fff;color:#1F2937;' +
      'padding:9px 24px 9px 11px;border:1px solid #E5E7EB;border-radius:12px;font-family:' + HP_FONT + ';' +
      'box-shadow:0 12px 34px rgba(15,23,42,.28);border-left:4px solid #0284C7;';
    // Позиционируем как выпадашку из кнопки-ключа (иначе — снизу слева).
    const kbtn = document.getElementById('eduson-loginlink-btn');
    if (kbtn) {
      const r = kbtn.getBoundingClientRect();
      box.style.top = Math.round(r.bottom + 6) + 'px';
      box.style.right = Math.round(Math.max(8, window.innerWidth - r.right - 4)) + 'px';
    } else {
      box.style.left = '14px';
      box.style.bottom = '14px';
    }
    const title = document.createElement('div');
    title.textContent = links.length > 1 ? 'Логин-линк — выбери курс' : 'Логин-линк';
    title.style.cssText = 'font-weight:800;font-size:11px;color:#0284C7;margin-bottom:6px;';
    box.appendChild(title);
    if (note) {
      const n = document.createElement('div');
      n.textContent = note;
      n.style.cssText = 'font-size:10px;color:#6B7280;font-weight:700;margin:-2px 0 6px;';
      box.appendChild(n);
    }
    links.forEach(function (l) {
      const a = document.createElement('a');
      a.href = l.url;
      a.rel = 'noopener noreferrer';
      const label = (l._matched ? '★ ' : '') + (l.course || 'вход без пароля');
      a.textContent = label;
      a.style.cssText = 'display:block;font-weight:700;font-size:11.5px;color:#075985;text-decoration:none;' +
        'border-radius:8px;padding:6px 9px;margin-top:4px;cursor:pointer;' +
        (l._matched
          ? 'background:#FEF9C3;border:1.5px solid #FACC15;'
          : 'background:#E0F2FE;border:1px solid #BAE6FD;');
      a.onclick = function (e) {
        e.preventDefault();
        try { GM_setClipboard(l.url); } catch (err) {}
        a.textContent = '✓ скопировано';
        setTimeout(function () { a.textContent = label; }, 2000);
      };
      box.appendChild(a);
    });
    const hint = document.createElement('div');
    hint.textContent = 'ЛКМ — копировать · ПКМ — открыть в инкогнито';
    hint.style.cssText = 'font-size:9.5px;color:#9CA3AF;margin-top:6px;font-weight:600;';
    box.appendChild(hint);
    const x = document.createElement('span');
    x.textContent = '✕';
    x.style.cssText = 'position:absolute;top:5px;right:8px;cursor:pointer;color:#9CA3AF;font-size:12px;line-height:1;';
    box.appendChild(x);
    document.documentElement.appendChild(box);

    // Окно сворачивается по клику вне его (Наталья, 03.09). Клик по самой кнопке-ключу
    // не считаем «мимо» — её обработчик сам закроет окно (иначе оно бы тут же открылось заново).
    // Логин-линки этой карточки кэшируются в памяти: повторный клик по ключу открывает их сразу.
    const killBox = function () {
      document.removeEventListener('mousedown', onLLOutside, true);
      clearTimeout(llGuard);
      if (box.isConnected) box.remove();
    };
    const onLLOutside = function (e) {
      if (!box.isConnected) { document.removeEventListener('mousedown', onLLOutside, true); return; }
      if (box.contains(e.target)) return;
      const kb = document.getElementById('eduson-loginlink-btn');
      if (kb && kb.contains(e.target)) return;
      killBox();
    };
    x.onclick = killBox;
    const llGuard = setTimeout(killBox, 600000); // страховка: 10 минут
    setTimeout(function () { document.addEventListener('mousedown', onLLOutside, true); }, 0);
  }

  function readCourseTarget() {
    const st = GM_getValue(STORE_KEY);
    if (st && st.course) return st.course;
    let el = document.querySelector(OMNI_FIELDS.course);
    if (!el || !isVisible(el)) el = findOmniInput(LABELS.course);
    if (el) { const v = (el.value || el.textContent || '').trim(); if (v && v !== '—') return v; }
    return '';
  }

  let loginLinkBusy = false;
  // Логин-линки последней карточки — в памяти (НЕ на диск, НЕ в консоль). Чтобы не гонять
  // ключ по несколько раз на одном кейсе: повторный клик открывает их сразу.
  let _loginLinkCache = { caseId: '', links: null, note: '' };
  function omniCaseId() { return (location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || ''; }

  async function copyLoginLink() {
    // Повторный клик по ключу — если окно открыто, просто закрыть.
    const openBox = document.getElementById('eduson-loginlink-box');
    if (openBox) { openBox.remove(); return; }
    if (loginLinkBusy) return;

    const caseId = omniCaseId();
    // Уже искали на этой карточке — показываем из памяти, в админку не идём.
    if (caseId && _loginLinkCache.caseId === caseId && _loginLinkCache.links && _loginLinkCache.links.length) {
      showLoginLinks(_loginLinkCache.links, _loginLinkCache.note);
      return;
    }

    loginLinkBusy = true;
    // Показать + запомнить по карточке.
    const present = function (links, note) {
      _loginLinkCache = { caseId: caseId, links: links, note: note || '' };
      showLoginLinks(links, note);
    };
    const R = iconRing('eduson-loginlink-btn');
    try {
      if (R) R.osc();

      // Основной путь — по ссылке из поля «АДМИНКА» (её уже нашёл магнит), не свободным поиском.
      let res = await lookupLoginLinks();

      // Запасной путь: поле АДМИНКА пустое → строгий поиск по amo-номеру (без свободного email).
      if (res.error === 'ADMINKA_EMPTY') {
        const st = GM_getValue(STORE_KEY) || {};
        const amoId = grabAmoIdFromPage() || st.amoLeadId || st.amoContactId || st.cardAmoId || '';
        if (!amoId) {
          if (R) R.fail();
          toast('Поле АДМИНКА пустое. Нажми сначала магнит 🧲 — он его заполнит.', 'warn', 10000);
          return;
        }
        res = await lookupLoginLinksByAmoId(amoId);
      }

      if (res.error === 'NOAUTH') {
        if (R) R.fail();
        toast('Админка не пустила 😿\nОткрой www.eduson.tv, залогинься и нажми ключ снова.', 'warn', 10000);
        return;
      }
      const links = res.links || [];
      if (!links.length) {
        if (R) R.fail();
        toast('😿 Логин-линк не нашёлся: ' + (res.error || 'неизвестно') + '.', 'warn', 9000);
        return;
      }
      if (R) R.done();
      if (links.length === 1) {
        present(links);
        return;
      }
      // Несколько курсов: показываем ВСЕ логин-линки. Если по курсу обращения
      // что-то уверенно подобралось — этот линк подсвечиваем ★ и ставим первым,
      // но остальные тоже на виду (курс обращения не всегда = нужный курс).
      const best = pickLoginLinkByCourse(links, readCourseTarget());
      if (best) {
        best._matched = true;
        const ordered = [best].concat(links.filter(function (l) { return l !== best; }));
        present(ordered, '★ — курс обращения; если нужен другой, бери его');
      } else {
        present(links);
      }
    } catch (e) {
      if (R) R.fail();
      toast('🙀 Ошибка при поиске логин-линка: ' + e.message, 'error');
    } finally {
      loginLinkBusy = false;
    }
  }

  // Индикатор статуса на кнопке шапки (🔑 / 🧲): .osc() — «работаю» (пульс),
  // .done() — зелёный, .fail() — красный, .set(1) — синий сплошной.
  // Никакого отдельного SVG-оверлея (он всегда чуть промахивался мимо кнопки на разных
  // масштабах — то торчал, то оставлял серую полоску). Вместо этого перекрашиваем и
  // утолщаем САМУ рамку кнопки: `box-sizing:border-box` → внешний размер кнопки не меняется,
  // рамка просто становится жирнее и цветной. Серому взяться неоткуда — это та же рамка.
  const RING_BORDER_DEF = '1.5px solid #5F6368';
  let ringCssDone = false;
  function ringCss() {
    if (ringCssDone) return; ringCssDone = true;
    const s = document.createElement('style');
    s.textContent = '@keyframes eduson-ring-pulse{0%,100%{box-shadow:0 0 0 0 rgba(2,132,199,.45)}50%{box-shadow:0 0 0 3px rgba(2,132,199,0)}}';
    (document.head || document.documentElement).appendChild(s);
  }
  function makeRing(btn) {
    ringCss();
    const set = function (prop, val) { try { btn.style.setProperty(prop, val, 'important'); } catch (e) {} };
    const clear = function () {
      try {
        btn.style.removeProperty('animation');
        btn.style.removeProperty('box-shadow');
        btn.style.removeProperty('border');
        btn.style.border = RING_BORDER_DEF;
      } catch (e) {}
    };
    const frame = function (color) { set('border', '2.5px solid ' + color); set('box-shadow', 'none'); set('animation', 'none'); };
    const reset = function () { clear(); };
    return {
      osc: function () { set('border', '2px solid #0284C7'); set('animation', 'eduson-ring-pulse 1.1s ease-in-out infinite'); },
      set: function () { frame('#0284C7'); },
      done: function () { frame('#16A34A'); setTimeout(reset, 1400); },
      fail: function () { frame('#DC2626'); setTimeout(reset, 3000); },
      hide: reset
    };
  }
  function iconRing(id) { const b = document.getElementById(id); return b && b._ring; }

  // Одна иконка в шапке кейса (ключ / магнит). Размер — как у нативных иконок омника,
  // чтобы не торчали вверх и не залезали на панель справа.
  function makeHdrIcon(id, svgHtml, titleText) {
    const btn = document.createElement('div');
    btn.id = id;
    btn.title = titleText;
    // Белый квадрат-подложка, обведённый в стиль коробки-кота: тонкий тёмный контур #5F6368 1.5px, без тени.
    // Обводим саму подложку, а не глиф — ключ и магнит остаются сплошными.
    btn.style.cssText = 'position:relative;width:30px;height:28px;flex:0 0 auto;box-sizing:border-box;' +
      'display:flex;align-items:center;justify-content:center;cursor:pointer;' +
      'background:#fff;border:1.5px solid #5F6368;border-radius:6px;transition:background .15s;';
    btn.innerHTML = svgHtml;
    const svg = btn.firstChild;
    // 19px на обе: viewBox магнита обрезан по глифу (был с большими полями и казался мельче ключа)
    if (svg && svg.style) { svg.style.width = '19px'; svg.style.height = '19px'; svg.style.display = 'block'; }
    btn.onmouseenter = function () { btn.style.background = '#EEF0F3'; if (svg) svg.style.fill = '#374151'; };
    btn.onmouseleave = function () { btn.style.background = '#fff'; if (svg) svg.style.fill = '#6B7280'; };
    btn._flash = function () { if (svg) { svg.style.fill = '#0284C7'; setTimeout(function () { svg.style.fill = '#6B7280'; }, 700); } };
    btn._ring = makeRing(btn);
    return btn;
  }

  // Ключ 🔑 + магнит 🧲 в шапке кейса OmniDesk — в одном контейнере, ПОСЛЕДНИМ ребёнком
  // панели `.request-content-title-act` (там нативное выравнивание работает).
  // Контейнер держим последним: если омник перерисовал шапку — на следующем «тике»
  // возвращаем на место. Высота 34px = высота строки → кнопки по центру, ничего не торчит.
  function ensureHeaderButtons() {
    if (!IS_OMNI) return;
    // Перешли на другой кейс (OmniDesk — SPA) — убираем окно логин-линка от прошлой карточки.
    const lb = document.getElementById('eduson-loginlink-box');
    if (lb && lb.dataset.caseId && lb.dataset.caseId !== omniCaseId()) lb.remove();
    const bar = document.querySelector('.request-content-title-act');
    if (!bar) {
      const ex = document.getElementById('eduson-hdr-btns');
      if (ex) ex.remove();
      return;
    }
    let wrap = document.getElementById('eduson-hdr-btns');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'eduson-hdr-btns';
      wrap.style.cssText = 'float:right;display:flex;align-items:center;gap:5px;height:34px;margin:0 14px 0 6px;';

      const keyBtn = makeHdrIcon('eduson-loginlink-btn', KEY_SVG,
        'Логин-линк студента (вход без пароля). Открывать только в инкогнито.');
      keyBtn.onclick = function (e) { e.stopPropagation(); keyBtn._flash(); copyLoginLink(); };

      const magBtn = makeHdrIcon('eduson-magnet-btn', MAGNET_SVG,
        'Заполнить карточку из amoCRM. Правый клик — панель с отчётом.');
      magBtn.onclick = function (e) {
        e.stopPropagation(); magBtn._flash(); smartFillOmni();
        // трекинг живёт в модуле «Пинги и теги» (другое замыкание) — шлём ему событие
        try { document.dispatchEvent(new CustomEvent('eduson-track', { detail: 'Помощник: Магнит' })); } catch (e2) {}
      };
      magBtn.oncontextmenu = function (e) {
        e.preventDefault(); e.stopPropagation();
        ensurePanel();
        const p = document.getElementById('eduson-helper-panel');
        if (p) p.style.display = (p.style.display === 'none') ? 'flex' : 'none';
      };

      wrap.appendChild(keyBtn);   // ключ слева
      wrap.appendChild(magBtn);   // магнит справа
    }
    // всегда последним ребёнком шапки — не даём кнопкам «уехать»
    if (bar.lastElementChild !== wrap) bar.appendChild(wrap);
    // фоновый прогрев данных для этого чата (сам ничего не заполняет)
    try { warmUp(); } catch (e) {}
  }
  function mkBtn(text, big) {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = big
      ? 'background:' + HP_ACC + ';color:#fff;border:none;border-radius:8px;padding:8px 16px;font-size:12px;font-weight:700;box-shadow:0 2px 8px rgba(2,132,199,.28);font-family:' + HP_FONT + ';transition:all 0.2s;cursor:pointer;'
      : 'background:#fff;color:' + HP_ACC + ';border:1.5px solid ' + HP_ACC_BD + ';border-radius:8px;padding:4px 12px;font-size:10px;font-weight:700;cursor:pointer;font-family:' + HP_FONT + ';transition:all 0.2s;';
    b.onmouseenter = function () {
      b.style.opacity = '.85';
      b.style.transform = 'scale(0.98)';
    };
    b.onmouseleave = function () {
      b.style.opacity = '1';
      b.style.transform = 'scale(1)';
    };
    return b;
  }
  function toast(msg, type, ms, onTap) {
    const colors = { ok: '#16A34A', warn: '#D97706', error: '#DC2626', info: '#0284C7' };
    const box = document.createElement('div');
    // Компактная белая карточка внизу слева — не перекрывает карточку клиента справа.
    box.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:2147483647;max-width:340px;background:#fff;color:#1F2937;padding:10px 28px 10px 14px;border:1px solid #E5E7EB;border-radius:14px;font-size:12px;line-height:1.5;font-family:' + HP_FONT + ';white-space:pre-wrap;box-shadow:0 12px 36px rgba(15,23,42,.22);border-left:5px solid ' + (colors[type] || colors.info) + ';';
    if (typeof msg === 'object' && msg) {
      const rows = [
        msg.name    && '👤 ' + msg.name,
        msg.emails && msg.emails.length && '✉️ ' + msg.emails.join(', '),
        msg.phones && msg.phones.length && '📞 ' + msg.phones.join(', '),
        msg.course  && '📚 ' + msg.course,
        msg.support && '📅 ' + msg.support,
      ].filter(Boolean);
      const missed = ['name', 'emails', 'phones', 'course', 'support'].filter(k => !msg[k] || !msg[k].length);
      box.textContent = rows.length ? rows.join('\n') : 'Ничего не распознано 😿';
      if (missed.length) box.textContent += '\nНе нашлось в амо: ' + missed.join(', ');
      box.textContent += '\n— — —\nДанные сохранены.';
    } else {
      box.textContent = msg;
    }
    // Крестик в углу — просто закрывает окошко, скрипт продолжает работать
    const closeX = document.createElement('span');
    closeX.textContent = '✕';
    closeX.title = 'Закрыть (не останавливает скрипт)';
    closeX.style.cssText = 'position:absolute;top:5px;right:9px;cursor:pointer;color:#9CA3AF;font-size:13px;line-height:1;padding:2px;';
    closeX.onmouseenter = function () { closeX.style.color = '#0284C7'; };
    closeX.onmouseleave = function () { closeX.style.color = '#9CA3AF'; };
    closeX.onclick = function (e) { e.stopPropagation(); box.remove(); };
    box.appendChild(closeX);
    if (onTap) {
      box.style.cursor = 'pointer';
      box.style.borderStyle = 'solid dashed solid solid';
      box.onclick = function () { box.remove(); try { onTap(); } catch (e) {} };
    } else {
      box.onclick = function () { box.remove(); };
    }
    document.documentElement.appendChild(box);
    setTimeout(function () { box.remove(); }, ms || 9000);
  }
  /* ---------- уведомление «поддержка закончилась» (Добби) ---------- */
  // Дата обращения = самое раннее сообщение студента в обращении (json-messages);
  // если не получилось достать — сегодняшняя дата. Поддержка закончилась, если дата
  // окончания в поле «ДАТА ПОДДЕРЖКИ» РАНЬШЕ даты обращения (13.05 обращение, 12.05 поддержка).
  let _supCase = '', _supReq = null, _supLoading = false, _supShownKey = '';
  function parseDMY(s) {
    const m = String(s || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  }
  function fmtDMY(d) {
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
  }
  function omniRecordId() {
    for (let i = 0; i < document.scripts.length; i++) {
      const mm = (document.scripts[i].textContent || '').match(/json-messages\/(\d+)/);
      if (mm) return mm[1];
    }
    const mm = document.documentElement.innerHTML.match(/json-messages\/(\d+)/);
    return mm ? mm[1] : '';
  }
  // Оповещение = Добби в левой колонке OmniDesk (над «Дополнительными опциями»),
  // облачко заходит на левый край поля ответа. Щелчок по Добби/облачку или Esc — закрыть.
  function closeSupportAlert(animate) {
    const box = document.getElementById('eduson-support-alert');
    if (!box) return;
    if (!animate) { box.remove(); return; }
    box.classList.add('out');
    setTimeout(function () { box.remove(); }, 450);
  }
  // Ставим Добби в низ левой колонки, прямо над футером «Дополнительные опции».
  function placeSupportAlert() {
    const box = document.getElementById('eduson-support-alert');
    if (!box) return;
    // чат: футер .chat_l_sidebar_footer; письмо (/cases/record/): ссылка «Дополнительные опции» в .sidebar-bottom-menu
    const sb = document.querySelector('.sidebar-cont'), ft = document.querySelector('.chat_l_sidebar_footer') ||
      document.querySelector('.sidebar-bottom-menu.add-options .dropdown-trigger-item') || document.querySelector('.sidebar-bottom-menu.add-options');
    let left = 8, bottom = 48;
    if (sb && ft) {
      const r = sb.getBoundingClientRect(), f = ft.getBoundingClientRect();
      if (r.width > 80 && f.top > 0) { left = Math.round(r.left) + 2; bottom = Math.round(window.innerHeight - f.top) + 6; }
    }
    box.style.left = left + 'px';
    box.style.bottom = bottom + 'px';
  }
  function showSupportAlert(supDate, reqDate) {
    closeSupportAlert();
    if (!document.getElementById('eduson-support-alert-css')) {
      const st = document.createElement('style');
      st.id = 'eduson-support-alert-css';
      st.textContent =
        '#eduson-support-alert{position:fixed;left:8px;bottom:48px;z-index:2147483647;cursor:pointer;font-family:' + HP_FONT + ';animation:dobIn .7s cubic-bezier(.2,1.25,.4,1)}' +
        '#eduson-support-alert.out{animation:dobOut .45s ease-in forwards}' +
        '@keyframes dobIn{from{transform:translateX(-120%);opacity:0}}' +
        '@keyframes dobOut{to{transform:translateX(-120%);opacity:0}}' +
        // Добби смотрит вправо — на облачко (сам рисунок уже повёрнут, зеркалить не нужно)
        '#eduson-support-alert img{display:block;height:210px;transform-origin:50% 100%;animation:dobSway 3.4s ease-in-out 1s infinite}' +
        '@keyframes dobSway{0%,100%{transform:rotate(1.2deg)}50%{transform:rotate(-1.6deg)}}' +
        // облако: «горбы» сверху и снизу (кружки и их тени) + общая обводка через drop-shadow
        '.dob-cl{position:absolute;left:196px;bottom:40px;width:200px;isolation:isolate;padding:18px 22px;background:#fff;border-radius:34px;text-align:center;font-size:17px;line-height:1.3;font-weight:800;color:#1e3a8a;' +
          'transform-origin:0 100%;filter:drop-shadow(2px 0 0 #93c5fd) drop-shadow(-2px 0 0 #93c5fd) drop-shadow(0 2px 0 #93c5fd) drop-shadow(0 -2px 0 #93c5fd) drop-shadow(0 10px 14px rgba(30,58,138,.22));' +
          'animation:dobPop .65s .5s cubic-bezier(.3,1.7,.5,1) backwards,dobFloat 3.4s 1.2s ease-in-out infinite}' +
        '.dob-cl:before,.dob-cl:after{content:"";position:absolute;z-index:-1;background:#fff;border-radius:50%}' +
        '.dob-cl:before{width:66px;height:66px;top:-26px;left:22px;box-shadow:84px 8px 0 -8px #fff}' +
        '.dob-cl:after{width:54px;height:54px;bottom:-20px;left:52px;box-shadow:78px -6px 0 -6px #fff}' +
        // «пузырьки мысли» ведут от облака влево, к голове Добби
        '.dob-cl .t{position:absolute;background:#fff;border-radius:50%;left:-15px;top:22px;width:18px;height:18px;animation:dobDot 1.6s ease-in-out infinite}' +
        '.dob-cl .t+.t{left:-32px;top:14px;width:11px;height:11px;animation-delay:.3s}' +
        // слова в облаке проявляются по одному
        '.dob-cl .w{display:inline-block;margin-right:.28em;opacity:0;animation:dobW .35s calc(1.1s + var(--i)*.16s) forwards}' +
        '@keyframes dobW{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
        '@keyframes dobPop{from{transform:scale(0);opacity:0}}' +
        '@keyframes dobFloat{0%,100%{translate:0 0}50%{translate:0 -7px}}' +
        '@keyframes dobDot{0%,100%{scale:1}50%{scale:1.35}}';
      document.head.appendChild(st);
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && document.getElementById('eduson-support-alert')) closeSupportAlert(true);
      }, true);
      window.addEventListener('resize', placeSupportAlert);
    }
    const days = Math.max(1, Math.round((reqDate - supDate) / 86400000));
    const words = 'У Добби больше нет хозяина. Добби — свободный эльф'.split(' ').map(function (w, i) {
      return '<span class="w" style="--i:' + i + '">' + w + '</span>';
    }).join('');
    const box = document.createElement('div');
    box.id = 'eduson-support-alert';
    box.title = 'Поддержка была до ' + fmtDMY(supDate) + ', обращение ' + fmtDMY(reqDate) + ' (позже на ' + days + ' дн.). Щёлкните, чтобы закрыть';
    box.innerHTML = '<img alt="" src="' + DOBBY_IMG + '">' +
      '<div class="dob-cl">' + words + '<span class="t"></span><span class="t"></span></div>';
    box.onclick = function () { closeSupportAlert(true); };
    document.documentElement.append(box);
    placeSupportAlert();
  }
  // Добби (перерисован Натальей, бейдж «Куратор»): обрезан по контуру, 270×300, WebP (~21 КБ вместо 2 МБ в SVG).
  const DOBBY_IMG = 'data:image/webp;base64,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';
  function loadRequestDate(caseKey) {
    _supLoading = true;
    const done = function (d) {
      _supLoading = false;
      if (_supCase !== caseKey) return;
      _supReq = d || new Date(new Date().setHours(0, 0, 0, 0));
      try { checkSupportAlert(); } catch (e) {}
    };
    const rid = omniRecordId();
    if (!rid) { done(null); return; }
    fetch('/staff/json-messages/' + rid, { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        const ms = (j && j.messages) || [];
        const client = ms.filter(function (x) { return !x.staff_fullname && !x.b_note; });
        const pool = client.length ? client : ms;
        let best = null;
        pool.forEach(function (x) {
          const d = parseDMY(x.received_at);
          const ts = +x.create_tstamp || 0;
          if (d && (!best || (ts && ts < best.ts))) best = { d: d, ts: ts || Infinity };
        });
        done(best ? best.d : null);
      })
      .catch(function () { done(null); });
  }
  function checkSupportAlert() {
    if (!IS_OMNI) return;
    const m = location.pathname.match(/\/staff\/cases\/(?:chat|record)\/(\d+-\d+)/);
    if (!m) { if (_supCase) { _supCase = ''; _supReq = null; _supShownKey = ''; closeSupportAlert(); } return; }
    if (m[1] !== _supCase) { _supCase = m[1]; _supReq = null; _supLoading = false; _supShownKey = ''; closeSupportAlert(); }
    const f = document.querySelector(OMNI_FIELDS.support);
    const sup = parseDMY(f && (f.value || f.textContent));
    if (!sup) return;
    if (!_supReq) { if (!_supLoading) loadRequestDate(_supCase); return; }
    if (sup >= _supReq) return;
    const key = _supCase + '|' + fmtDMY(sup) + '|' + fmtDMY(_supReq);
    if (key === _supShownKey) return;
    _supShownKey = key;
    showSupportAlert(sup, _supReq);
  }

  /* ---------- запуск ---------- */
  // Раньше здесь крутился setInterval каждые 1.5 с — постоянная фоновая нагрузка,
  // даже когда на странице ничего не менялось. Теперь реагируем на реальные
  // изменения DOM (с коротким дебаунсом) + редкий страховочный проход,
  // и ничего не делаем в фоновой вкладке.
  function keepSynced(fn) {
    let pending = false;
    const kick = function () {
      if (pending) return;
      pending = true;
      setTimeout(function () { pending = false; try { fn(); } catch (e) {} }, 500);
    };
    try {
      new MutationObserver(kick).observe(document.body || document.documentElement,
        { childList: true, subtree: true });
    } catch (e) { /* нет MutationObserver — останется страховочный интервал */ }
    window.addEventListener('popstate', kick);
    setInterval(function () { if (!document.hidden) { try { fn(); } catch (e) {} } }, 5000);
    try { fn(); } catch (e) {}
  }
  if (IS_AMO || IS_OMNI) {
    console.log(TAG, 'запущен на', location.host, 'версия ' + VER);
    keepSynced(function () { ensurePanel(); removeHelperBadge(); ensureHeaderButtons(); checkSupportAlert(); });
  }

  /* ==================== МОДУЛЬ «Пинги и теги» (бывший Eduson Curator — Tools) ====================
     Раньше был отдельным юзерскриптом Slytherin7k/Curator-Tools. Слит сюда: одна установка,
     одна версия, общий репозиторий. Код изолирован в своём замыкании — со «старым» Хэлпером
     не конфликтует (все имена локальные). Кнопка-чат 💬 сама встаёт в общий ряд #eduson-hdr-btns. */
  (function () {
    'use strict';
  const VER = '1.62.6'; // синхр. с Хэлпером
  const ON_OMNI = /(^|\.)omnidesk\.ru$/.test(location.hostname);
  const TAG = '[curator-tools]';
  const ACC = '#0284C7';
  const ACC_DEEP = '#075985';
  const ACC_BD = '#BAE6FD';
  const FONT = 'Nunito, system-ui, -apple-system, "Segoe UI", sans-serif';

  /* ==================== СПРАВОЧНИК ==================== */
  // Кластеры: продакт + лид контента + ключевые слова курса для автоподсказки.
  // Автоподсказка — не обязательна: в панели всегда можно выбрать кластер вручную.
  const CLUSTERS = {
    'Менеджмент': {
      product: { name: 'Александр Зырянов', tag: '@alexanderzyryanov' },
      lead: { name: 'Алиса Арцыман', tag: '@alicearts' },
      kw: ['коммерческ', 'генеральн', 'исполнительн', ' ceo', 'роп ', 'управление командами', 'управление командой',
           'директор по продаж', 'менеджер отдела продаж', 'менеджер по продаж', 'отдел продаж', 'soft skills',
           'софт скилл', 'софт-скилл', 'управление продажами', 'тайм-менеджмент', 'тайм менеджмент',
           'бизнес-консультант', 'бизнес консультант', 'директор по закупкам', 'клиентск', 'категорийн',
           'антикризис', 'малым бизнесом', 'госзакуп', 'управление закупками', 'для отдела продаж', 'руководител',
           'лидер', 'управление медицинск', 'менеджмент', 'управление персоналом организации', 'операционн управлени']
    },
    'Финансы': {
      product: { name: 'Зоя Гавриленко', tag: '@zoya_vlady' },
      lead: { name: 'Денис Соболев', tag: '@densoboldr' },
      kw: ['финанс', 'финдир', 'управление финансами', 'операционный директор', 'экономик', 'управление предприятием',
           'операционное управление', 'финансовое моделир', 'фин модел', 'стратегическому развитию',
           'стратегическое управление', 'нефинансист', 'по строительству', 'по производству', 'инвестицион',
           'emba', 'мсфо', 'бюджетир', 'казначей', 'управленческий учёт', 'управленческий учет']
    },
    'Бухгалтерия': {
      product: { name: 'Джу', tag: '@hey_juliko' },
      lead: { name: 'Алан Гадзаонов', tag: '@alangadzaonov' },
      kw: ['бухгалтер', 'бухучёт', 'бухучет', 'бухгалтерск', ' 1с', '1с:', 'зарплата и кадры', 'основы учёта',
           'основы учета', 'excel', 'эксель', 'google-таблиц', 'гугл-таблиц', 'ms office', 'мастер презентаций',
           'право для бизнеса', 'внутренний аудитор', 'аудит', 'налог', 'ндс', 'усн', 'первичк',
           'кадровое делопроизводств']
    },
    'Маркетинг и дизайн': {
      product: { name: 'Александр Шамша', tag: '@Ashamsha' },
      lead: { name: 'Анастасия Злобина', tag: '@zlobina_nastya' },
      kw: ['маркетолог', 'маркетинг', 'smm', 'смм', 'копирайт', 'веб-дизайн', 'веб дизайн', 'графическ дизайн',
           'дизайнер', 'дизайн интерьер', 'трафик', 'таргет', 'контекстн реклам', 'seo', 'сео', 'реклам',
           'бренд', 'пиар', ' pr ', 'контент-маркет', 'интерьер', '3ds max', '3д макс', '3d max', 'revit',
           'autodesk', 'фотошоп', 'photoshop', 'figma', 'фигма']
    },
    'IT и Аналитика': {
      product: { name: 'Дмитрий Пронин', tag: '@Dmitriy_PR0' },
      lead: { name: 'Екатерина Гудовская', tag: '@egudovskaia' },
      kw: ['аналитик', 'data science', 'дата сайнс', 'датасайнс', 'power bi', 'sql', ' bi ', ' bi:', 'python',
           'питон', 'frontend', 'фронтенд', 'бэкенд', 'backend', 'fullstack', 'фулстек', 'веб-разработчик',
           'веб разработчик', 'разработчик', 'разработк', 'программир', 'программист', 'кодинг', 'coding',
           'vibe coding', 'вайб', 'тестировщик', 'тестирован', 'qa', 'it-директор', 'it директор', 'it-специалист',
           'айти', 'devops', 'девопс', 'кибербез', 'информационн безопасн', 'базы данных', ' java', 'javascript',
           'c++', 'nocode', 'ноукод', 'low-code', 'машинн обучени', 'ml ', 'нейросет']
    },
    'МПП (маркетплейсы, проекты, продакт)': {
      product: { name: 'Михаил Свирин', tag: '@mikhail_svirin' },
      lead: { name: 'Анна Серебрякова', tag: '@serebryaka' },
      kw: ['менеджер проект', 'маркетплейс', 'продакт', 'продукт-менеджер', 'продуктовый', 'управление проект',
           'проектами', 'project manager', 'проджект', 'по логистике', 'логист', 'склад', 'wildberries',
           'вайлдберриз', ' wb ', 'ozon', 'озон', 'поставк', 'цифровое предприним', 'cpo', 'проектного офиса',
           'управление логистикой', 'цепями поставок', 'цепочк поставок', 'инженер пто', 'птo', 'autocad',
           'автокад', 'в строительстве', 'управление строит', 'девелопмент']
    },
    'HR и психология': {
      product: { name: 'Анна Фирсова', tag: '@yatriks' },
      lead: { name: 'Алиса Арцыман', tag: '@alicearts' },
      kw: ['психолог', 'психотерап', ' hr', 'hr-', 'hr:', 'эйчар', 'управлению персоналом', 'управление персоналом',
           'подбор персонала', 'рекрут', 'рекрутер', 'адаптац персонал', 'обучение и развитие', 't&d', 'методист',
           'методолог', 'образовательн программ', 'продюсер онлайн', 'продюсер курс', 'онлайн-репетитор',
           'репетитор', 'развитие персонала', 'обучению персонала', 'обучения персонала', 'обучение персонала',
           'кадровое делопроизводств', 'кадровое дело', 'бизнес-ассистент', 'ассистент руковод',
           'mini-mba', 'мини-mba', 'коуч', 'наставник']
    },
    'Отраслевое управление': {
      product: { name: 'Алиса Затона', tag: '@alisa_zatona' },
      lead: null,
      kw: ['отраслев', 'госсектор', 'государственн управлени', 'медицинск организац', 'управление в образован']
    },
    'Ресейл': {
      product: { name: 'Дмитрий Пронин', tag: '@Dmitriy_PR0' },
      lead: null,
      note: 'ресерчер — Николай Екимов @n_ekimov',
      kw: ['ресейл', 'resale']
    },
    'Детские курсы': {
      product: { name: 'Даниил Терентев', tag: '@dd_terentev' },
      lead: null,
      kw: ['детск', 'для детей', 'школьник', 'подростк', 'для ребёнк', 'для ребенк']
    }
  };
  const CLUSTER_NAMES = Object.keys(CLUSTERS);

  // Кластер → РОП (руководитель отдела продаж). Для пинга в ПКК, когда МОП не найден.
  const CLUSTER_ROP = {
    'Менеджмент':                          { name: 'Александр Фоменко',    tag: '@av_fomenko' },
    'Финансы':                             { name: 'Александр Кондратьев', tag: '@kondratev_av' },
    'Бухгалтерия':                         { name: 'Александр Кондратьев', tag: '@kondratev_av' },
    'Маркетинг и дизайн':                  { name: 'Владимир Толстов',     tag: '@Vladimir_Tolstov_m' },
    'IT и Аналитика':                      { name: 'Денис Клементович',    tag: '@Klem_Den_lucky' },
    'МПП (маркетплейсы, проекты, продакт)': { name: 'Александр Фоменко',   tag: '@av_fomenko' },
    'HR и психология':                     { name: 'Александр Фоменко',    tag: '@av_fomenko' }
  };

  // Команды продаж: руководитель → тег + список МОП
  // mops: строка «Фамилия Имя» — либо пара ['Фамилия Имя', '@личный_тег'].
  // Личные теги МОПов собраны 31.08.2026 из ТГ-чата «Передача клиентов кураторам»
  // (см. reference-mop-tags). Без пары / без тега — в панели покажем тег руководителя.
  // ЭТО ВСТРОЕННЫЙ (запасной) СПИСОК. Актуальный состав команд подтягивается из
  // Google-таблицы «Файл для распределения сделок» (см. loadSalesTeams ниже);
  // если таблица недоступна — работаем по этому списку.
  const TEAMS_BUILTIN = {
    'Людмила Отрокуша': { tag: '@Mila_Otrokusha', dept: 'департамент Кобзева',
      mops: [['Косарев Юрий', '@KOSAREV_YURII'], ['Перова Юлия', '@perovayu'], ['Лобков Артур', '@lobkovartur'], ['Бондаренко Андрей', '@Bondarenko_Andreyy'], ['Мартышкина Ольга', '@martyshkinaolga'], ['Пасхалиди Димитрий', '@eduson_dimitri'], ['Зинченко Алена', '@alena_zinchenko27']] },
    'Александр Куликов': { tag: '@alexandrkulikof', dept: 'департамент Кобзева',
      mops: [['Ильина Диана', '@dianaailina'], ['Кухто Арина', '@arinakuhto'], ['Беспалов Евгений', '@EMBespalov'], ['Забродская Карина', '@Karina_Zabrodskaya'], ['Пухова Полина', '@polya1995'], ['Пруненко Татьяна', '@tanya_prunenko']] },
    'Александр Кондратьев': { tag: '@kondratev_av', dept: 'РОП Финансы и Бухгалтерия · департамент Кобзева',
      mops: [['Данилов Алексей', '@alexeydaniloov'], ['Руденко Оксана', '@Oksana_Ru4'], ['Рассомакин Иван', '@RassomakinI'], ['Шапошникова Натали', '@n_shaposhnikova'], ['Шевелева Ксения', '@Shevelevaks']] },
    'Марина Чехова': { tag: '@marinachekhova', dept: 'департамент Кобзева',
      mops: [['Жолобова Анастасия', '@anastasia_dmitrievna_8'], ['Крестьянникова Александра', '@aleksandrakrestyannikova'], ['Гурулёва Дарья', '@Darya39'], ['Шарапова Анастасия', '@Sharapova_nastena'], 'Соколова Анастасия', 'Иваненко Андрей'] },
    'Александр Фоменко': { tag: '@av_fomenko', dept: 'РОП Менеджмент, МПП и HR · департамент Шарипова',
      mops: [['Дубровина Ольга', '@dubrosha_o'], ['Попова Анастасия', '@Anastasiia_alex_p'], ['Красовский Антон', '@Anton_Eduson'], 'Гетманов Николай', ['Мишин Иван', '@Ivan8Mishin'], ['Костюк Матвей', '@matthew_perry_eee'], ['Иванов Алексей', '@AlexIvan07'], 'Байраковский Кирилл'] },
    'Виталий Львовский': { tag: '@lvovskiy_vit', dept: 'департамент Шарипова',
      mops: [['Кузнецова Екатерина', '@ekaterina_mnogoslov'], ['Шмаков Юрий', '@shmakov_y'], ['Зыбченко Анастасия', '@nastya_eduson'], ['Сопилкина Наталья', '@NataliSopilkina'], ['Соловьева Светлана', '@SolovevaSvetlanaV'], 'Пилипенко Ольга', ['Уварова Ольга', '@OlgaUvarovaEDU'], 'Скакун Артур'] },
    'Анар Шабанов': { tag: '@az_anar', dept: 'департамент Шарипова',
      mops: [['Константинова Екатерина', '@E_Konstantinovaa'], ['Тагиль Карина', '@Karinatahil'], ['Кузнецов Артур', '@artur_kuznecov'], ['Левченко Владислав', '@vlevchenko84'], ['Пименова Виктория', '@pimenovaviktoria'], ['Тихомирова Алина', '@alina_niz'], ['Сычева Татьяна', '@tanyasycheva']] },
    'Владислав Кожанов': { tag: '@kozhanov_eduson', dept: 'департамент Шарипова',
      mops: [['Печинога Валерия', '@Valeria_Pechinoga_Eduson'], ['Шеханова Лилия', '@liliya_shekhanova'], ['Негреева Диана', '@negreevadi'], ['Агаджанян Валерия', '@agad_val'], 'Рагимов Максун', 'Тихомирова Мария'] },
    'Денис Клементович': { tag: '@Klem_Den_lucky', dept: 'РОП IT и Аналитика',
      mops: [['Соколовский Александр', '@A_Sokolovskii'], ['Виноградов Виктор', '@Vic_Vinogradov'], ['Рябова Эльвира', '@rbv_elya'], ['Шум Карина', '@karinashum'], ['Качегова Даяна', '@sukskil'], ['Яловегин Николай', '@love_tea_oolong'], ['Ильницкий Илларион', '@illarion_ilnitskiy'], ['Гончарова Ирина', '@irinagoncharova63'], ['Денежкин Никита', '@n_denezhkin'], ['Журавлева Евгения', '@svobodacoach'], 'Зинкевич Елизавета'] },
    'Владимир Толстов': { tag: '@Vladimir_Tolstov_m', dept: 'РОП Маркетинг',
      mops: [['Прохорова Василиса', '@Vasilisa_Prokhorova'], ['Романова Людмила', '@romanovalyud'], ['Гусев Кирилл', '@digital_0000'], ['Квон Екатерина', '@Katerinakvon'], 'Сартакова Евгения', ['Умнова Виктория', '@Umvikayar'], 'Максимов Владислав', 'Папко Екатерина'] },
    'Давид Багатурия': { tag: '@D_Bagaturia', dept: '',
      mops: [['Белеева Мария', '@maria_beleeva'], ['Фролова Екатерина', '@frol_katrin'], ['Лем Станислав', '@stan_lem'], ['Степанов Петр', '@PeterStepanov'], ['Михайлова Карина', '@karina_michailova'], ['Брудковски Александра', '@brudkovski'], ['Гагилев Дмитрий', '@Gagilev'], 'Вендин Максим', 'Золотарев Игорь'] }
  };

  // Живой справочник команд: сначала — встроенный список выше, после загрузки
  // Google-таблицы распределения сделок заменяется на актуальный.
  let TEAMS = TEAMS_BUILTIN;

  // Нормализация ФИО: регистр, ё→е, только буквы, слова по алфавиту (порядок не важен).
  function mopNorm(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z]+/g, ' ')
      .trim().split(/\s+/).filter(Boolean).sort().join(' ');
  }

  // Личные ТГ-теги МОПов. Основа — из встроенного списка (собраны 31.08.2026 из ТГ-чата
  // «Передача клиентов кураторам»). НОВЫЕ теги дописывать сюда, в MOP_TAGS_EXTRA:
  //   'Фамилия Имя': '@тег',
  const MOP_TAGS_EXTRA = {
    // 'Иванов Иван': '@ivanov',
  };
  const MOP_TAGS = (function () {
    const d = {};
    Object.keys(TEAMS_BUILTIN).forEach(function (lead) {
      TEAMS_BUILTIN[lead].mops.forEach(function (m) {
        if (Array.isArray(m) && m[1]) d[mopNorm(m[0])] = m[1];
      });
    });
    Object.keys(MOP_TAGS_EXTRA).forEach(function (nm) { d[mopNorm(nm)] = MOP_TAGS_EXTRA[nm]; });
    return d;
  })();

  // Известные РОПы: имя (именительный падеж) → тег. Дописывать при появлении новых.
  const ROP_TAGS = {
    'Людмила Отрокуша': '@Mila_Otrokusha',
    'Александр Куликов': '@alexandrkulikof',
    'Александр Кондратьев': '@kondratev_av',
    'Марина Чехова': '@marinachekhova',
    'Александр Фоменко': '@av_fomenko',
    'Виталий Львовский': '@lvovskiy_vit',
    'Анар Шабанов': '@az_anar',
    'Владислав Кожанов': '@kozhanov_eduson',
    'Денис Клементович': '@Klem_Den_lucky',
    'Владимир Толстов': '@Vladimir_Tolstov_m',
    'Давид Багатурия': '@D_Bagaturia'
  };
  const DEPT_GEN = { 'кобзев': 'Кобзева', 'шарипов': 'Шарипова', 'семериков': 'Семерикова' };
  // «Александра Кондратьева» ≈ «Александр Кондратьев»: первые 4 буквы каждого слова, по алфавиту.
  function ropStemKey(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z ]+/g, ' ')
      .trim().split(/\s+/).filter(Boolean).map(function (w) { return w.slice(0, 4); }).sort().join(' ');
  }
  const ROP_STEM = (function () {
    const idx = {};
    Object.keys(ROP_TAGS).forEach(function (nm) { idx[ropStemKey(nm)] = nm; });
    return idx;
  })();
  function resolveRop(gen) {
    const hit = ROP_STEM[ropStemKey(gen)];
    if (hit) return { name: hit, tag: ROP_TAGS[hit] };
    return { name: String(gen || '').replace(/\s+/g, ' ').trim(), tag: '' };
  }

  // ---- Google-таблица «Файл для распределения сделок» ----
  // Каждый месяц лид заводит НОВУЮ вкладку с именем «<Месяц> <Год>» (напр. «Сентябрь 2026»),
  // старые уезжают в группу. Поэтому берём вкладку ПО ИМЕНИ текущего месяца, а не по gid/ссылке
  // (ссылка/gid привязаны к конкретному месяцу и через месяц устареют).
  // A — «Команда <РОП в род. падеже> (<Директор>)», B — ФИО МОПа «Фамилия Имя».
  // Берём только связки МОП↔РОП; личные теги — из MOP_TAGS выше (вручную).
  const TEAMS_SHEET_ID = '1fMlDk-jAIDIr17qEnJw2lbkmYI5pM8XyHoOwAOVf8bE';
  const RU_MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  function salesSheetName(monthOffset) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + (monthOffset || 0));
    return RU_MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function teamsFromRows(rows) {
    const out = {}, seen = {};
    (rows || []).forEach(function (r) {
      const a = (r[0] || '').replace(/\s+/g, ' ').trim();
      const b = (r[1] || '').replace(/\s+/g, ' ').trim();
      if (!a || !b) return;
      const m = a.match(/^команд[аы]\s+(.+?)\s*(?:\(([^)]*)\)\s*)?$/i);
      if (!m) return;                                        // не строка команды
      if (!/[а-яё]/i.test(b) || /^менеджер$/i.test(b)) return; // заголовок / мусор
      const rop = resolveRop(m[1]);
      const deptRaw = (m[2] || '').toLowerCase().trim();
      const dept = deptRaw ? ('департамент ' + (DEPT_GEN[deptRaw] || m[2].trim())) : '';
      if (!out[rop.name]) out[rop.name] = { tag: rop.tag, dept: dept, mops: [] };
      const nk = mopNorm(b);
      if (seen[rop.name + '|' + nk]) return;
      seen[rop.name + '|' + nk] = 1;
      const personal = MOP_TAGS[nk] || '';
      out[rop.name].mops.push(personal ? [b, personal] : b);
    });
    let cnt = 0;
    Object.keys(out).forEach(function (k) { cnt += out[k].mops.length; });
    return cnt >= 5 ? out : null;                            // мало данных — не доверяем, остаёмся на встроенном
  }

  // gviz отдаёт лист как HTML-таблицу (только колонки A,B). В <title> ответа — имя листа,
  // который Google РЕАЛЬНО отдал: если запрошенной вкладки ещё нет, gviz молча подставляет
  // первый лист — ловим это по несовпадению title и не берём чужой месяц.
  function fetchMonthSheet(name) {
    const url = 'https://docs.google.com/spreadsheets/d/' + TEAMS_SHEET_ID +
      '/gviz/tq?tqx=out:html&sheet=' + encodeURIComponent(name) +
      '&tq=' + encodeURIComponent('select A, B') + '&_cb=' + Date.now();
    return gmText(url).then(function (html) {
      if (/id="gaia_loginform"|accounts\.google\.com\/(?:v3\/signin|ServiceLogin)|ServiceLogin/i.test(html.slice(0, 1200))) {
        throw new Error('NOAUTH');
      }
      let doc;
      try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return null; }
      const title = ((doc.querySelector('title') || {}).textContent || '').trim();
      if (title && title !== name) return null;   // gviz свалился на другой лист — вкладки месяца ещё нет
      const rows = [];
      doc.querySelectorAll('table tr').forEach(function (tr) {
        const cells = [];
        tr.querySelectorAll('th,td').forEach(function (td) { cells.push(td.textContent || ''); });
        if (cells.length) rows.push(cells);
      });
      return teamsFromRows(rows);
    });
  }

  function loadSalesTeams() {
    return fetchMonthSheet(salesSheetName(0)).then(function (t) {
      if (t) { _salesTeamsSheet = salesSheetName(0); return t; }
      // начало месяца, вкладку ещё не завели — берём прошлый месяц
      return fetchMonthSheet(salesSheetName(-1)).then(function (t2) {
        if (t2) _salesTeamsSheet = salesSheetName(-1);
        return t2;
      });
    });
  }

  let _salesTeamsAt = 0;          // время последней успешной загрузки
  let _salesTeamsInflight = null;
  let _salesTeamsErr = '';
  let _salesTeamsSheet = '';      // с какого листа взят текущий справочник
  // cb(changed): changed=true, если справочник обновился и открытую вкладку стоит перерисовать.
  function ensureSalesTeams(cb) {
    cb = cb || function () {};
    if (_salesTeamsAt && Date.now() - _salesTeamsAt < 10 * 60 * 1000) { cb(false); return; }
    if (_salesTeamsInflight) { _salesTeamsInflight.then(cb); return; }
    _salesTeamsInflight = loadSalesTeams().then(function (parsed) {
      _salesTeamsInflight = null;
      if (!parsed) { _salesTeamsErr = 'не нашла вкладку «' + salesSheetName(0) + '» в таблице'; return false; }
      TEAMS = parsed; _salesTeamsAt = Date.now(); _salesTeamsErr = '';
      rebuildMopIndex();
      return true;
    }).catch(function (e) {
      _salesTeamsInflight = null;
      _salesTeamsErr = (e && e.message === 'NOAUTH')
        ? 'нет доступа — войди в Google-аккаунт с доступом к таблице'
        : 'не удалось загрузить (' + ((e && e.message) || 'ошибка') + ')';
      return false;
    });
    _salesTeamsInflight.then(cb);
  }

  // МОП (в любом порядке слов) → { tag: личный ТГ, rg: тег руководителя }. Для автоподстановки в пинги.
  let _mopMap = {};
  function rebuildMopIndex() {
    const idx = {};
    Object.keys(TEAMS).forEach(function (lead) {
      const rg = TEAMS[lead].tag;
      TEAMS[lead].mops.forEach(function (m) {
        const nm = Array.isArray(m) ? m[0] : m;
        idx[mopNorm(nm)] = { name: nm, tag: (Array.isArray(m) && m[1]) || '', rg: rg };
      });
    });
    _mopMap = idx;
  }
  rebuildMopIndex();
  const MOP_INDEX = { get: function (name) { return _mopMap[mopNorm(name)] || null; } };

  const DZ_DEFAULT = { name: 'Мария Старцева', tag: '@maria_startceva' };
  const DZ_REVIEWERS = [
    { name: 'Юлия Проняева', tag: '@yilya_pronyaeva' }
  ];

  // Проверяющие ДЗ курса «Графический дизайнер» — 17.09.2026, от Натальи.
  // Разбиты по тому, КУДА пинговать (свой чат/группа), а не всё в одну кучу.
  // «Без Telegram» — тега нет, пингуем Машу или Юлю вручную (см. note группы).
  const DZ_GD_GROUPS = [
    {
      title: 'Группа "Проверка ДЗ: Графический дизайнер"',
      rows: [
        { name: 'Надежда Шелест', tag: '@Nadya_Zhu', email: 'nadya18zh@gmail.com' },
        { name: 'Ника Ожаровская', tag: '@nikaozharovskaya', email: 'nika.soboleva.11@gmail.com' }
      ]
    },
    {
      title: 'Группа "Eduson Дизайн — чат с экспертом"',
      rows: [
        { name: 'Екатерина Козлова', tag: '@ekozlove', email: 'koza-design@yandex.ru' }
      ]
    },
    {
      title: 'Группа "Academy | Проверка домашних заданий"',
      rows: [
        { name: 'Даниил Тюрин', tag: '@TurinDE', email: 'd.tiurin@eduson.tv' },
        { name: 'Вадим Романенко', tag: '@vadim_romanenk0', email: 'v.romanenko@eduson.tv' },
        { name: 'Нина Валикова (Пилипенко)', tag: '@Chosi88', email: 'n.pilipenko@eduson.tv' },
        { name: 'Валерия Каторкина', tag: '@valeria_katt', email: 'V.katorkina@eduson.tv' },
        { name: 'Екатерина Шершнева', tag: '@rrinaa', email: 'e.shershneva@eduson.tv' }
      ]
    },
    {
      title: 'Пинговать через Машу или Юлю',
      highlight: true,
      note: 'Тега нет — пиши Маше (@maria_startceva) или Юле (@yilya_pronyaeva)',
      rows: [
        { name: 'Светлана Аксенова', email: '9817642218@inbox.ru' },
        { name: 'Анастасия Анпилогова', email: 'chudesign@mail.ru' },
        { name: 'Катерина Пережогина', email: '9870332516@mail.ru' },
        { name: 'Полина Морозова', email: 'pellochkaaa@yandex.ru' }
      ]
    }
  ];

  const DIPLOMA_OWNER = { name: 'Антон Трепко', tag: '@anteneshe' };

  // Ответственные за вопросы (контент) — для пинга «Завис вопрос», режим «есть ответственный».
  // Выпадающий список + поиск по имени. Дополнять строками.
  const QUESTION_RESPONSIBLES = [
    { name: 'Лиза Сорокина', tag: '@lmisoa' },
    { name: 'Вадим', tag: '@VadimIvasch' },
    { name: 'Татьяна Венерцева', tag: '@TatianaVenerceva' },
    { name: 'Дмитрий Кочетков', tag: '@Erich_August' },
    { name: 'Ярослав Сединин', tag: '@sedininyaros' },
    { name: 'Юрий Быков', tag: '@YuryEngBykov' },
    { name: 'Даниил Маляревич', tag: '@DASH_GH' },
    { name: 'Нина Волкова', tag: '@lactevias' },
    { name: 'Агата', tag: '@agathacca' },
    { name: 'Елизавета Микалаускайте', tag: '@emikalauskayte' },
    { name: 'Яна', tag: '@vselennaya_sarcazma' },
    { name: 'Амина Гайнуллина', tag: '@ma_cherrrie' },
    { name: 'Яков Дмитриев', tag: '@Dmitriev_Yakov' },
    { name: 'Елизавета Власова', tag: '@Elizaveta_Vlasova_1878' },
    { name: 'Виктория Янченко', tag: '@vikulik0' },
    { name: 'Евгения Прижимова', tag: '@foreugenia' },
    { name: 'Дилиара Шаймарданова', tag: '@dilya_0298' },
    { name: 'Арина', tag: '@welllwelllwelll' },
    { name: 'Денис Чумаков', tag: '@ingbasterddd' },
    { name: 'Жанна Нутевги', tag: '@z_nutevgi' },
    { name: 'Полина Макарова', tag: '@magisch_waage' },
    { name: 'Наташа Сергеева', tag: '@dea_nati' },
    { name: 'Денис Касаткин', tag: '@d_a_kasatkin' }
  ];

  const ESCALATIONS = [
    { name: 'Юля Проняева', tag: '@yilya_pronyaeva', note: 'справки об оплате, дипломы, негатив из чатов, претензии, сложные и негативные кейсы, непонятки по тикетам · можно в чат онбординга' },
    { name: 'Маша Киликян', tag: '@Sh_enma', note: 'закрывающие документы, справки' },
    { name: 'Лена Чубарь', tag: '@El_Chubb', note: 'ЭДО по закрывающим' },
    { name: 'Антон Трепко', tag: '@anteneshe', note: 'отправка диплома, проверка в ФИС ФРДО · замещение Маши Киликян по закрывающим' },
    { name: 'Катя Дедловская', tag: '@ededlovskaya', note: 'стажировка в IT и дизайне — тегать в чатах соответствующих кластеров' },
    { name: 'Мария Дудникова', tag: '@dudnikovamary', note: 'отключение от рассылки контактов, маркетинг' },
    { name: 'Поиск эксперта для консультации', tag: '@ededlovskaya @ChristinaErnandez', note: 'Катя Дедловская, Кристина Эрнандес · доска в Notion + чат обсуждения консультаций — задачу на доску ставим всегда' }
  ];

  // B2B — тоже департамент. Директора департаментов + B2B.
  const DIRECTORS = [
    { name: 'Александр Кобзев', tag: '@A_Kobzev', note: 'департамент Финансы и Бухгалтерия' },
    { name: 'Вагиз Шарипов', tag: '@vagiz_sh', note: 'департамент Менеджмент, МПП и HR' },
    { name: 'Алексей Семериков', tag: '@Semerikov_Aleksey', note: 'департамент Маркетинг, IT и Аналитика' },
    { name: 'Лена Чубарь', tag: '@El_Chubb', note: 'департамент B2B' },
    { name: 'Ленара Галялиева', tag: '@Lenara_Galyalieva', note: 'департамент B2B' }
  ];

  // Ситуации для пинга в чат «Передача клиентов кураторам» (ПКК).
  //   needsCourse — в тексте есть {курс} (подставляется из карточки, можно поправить).
  //   toRop — пишем не МОПу, а РОПу кластера (тег из CLUSTER_ROP по кластеру сделки).
  const PKK_SUBS = [
    { id: 'wrote', label: 'Написал в амо и ждёт ответа',
      text: '{тег}\nПривет! Клиент написал тебе в амо и ждёт ответа. Свяжись, пожалуйста.\n{ссылка}' },
    { id: 'gift_choice', label: '1+1 — нужна консультация по выбору',
      text: '{тег}\nПривет! Клиент просит помочь с выбором подарочного курса по 1+1, не может определиться с направлением. Свяжись, пожалуйста.\n{ссылка}' },
    { id: 'gift_promised', label: '1+1 — обещали курс дороже основного', needsCourse: true,
      text: '{тег}\nПривет! Клиент говорит, что при покупке обещали в подарок «{курс}» — он дороже основного. Подскажи, пожалуйста, что зафиксировано по сделке. Подключаем?\n{ссылка}' },
    { id: 'paid_noaccess', label: 'Оплатил — доступа нет / сделка не реализована',
      text: '{тег}\nПривет! Клиент пишет, что оплатил, а доступ ему не ушёл. Посмотри, пожалуйста, что со сделкой.\n{ссылка}' },
    { id: 'blocked', label: 'Курсы заблокированы',
      text: '{тег}\nПривет! У клиента заблокирован доступ к курсу, запросов нам не нашли. Подскажи, пожалуйста, в чём причина?\n{ссылка}' },
    { id: 'upgrade', label: 'Хочет доплатить / апгрейд тарифа',
      text: '{тег}\nПривет! Клиент хочет доплатить и повысить тариф / взять ещё курс. Свяжись, пожалуйста.\n{ссылка}' },
    { id: 'swap', label: 'Замена курса с консультацией', needsCourse: true,
      text: '{тег}\nПривет! Клиент хочет заменить курс «{курс}», нужна консультация по выбору. Свяжись, пожалуйста.\n{ссылка}' },
    { id: 'torop', label: 'МОП не найден → писать РОПу', toRop: true,
      text: '{тег}\nПривет! Не нашла менеджера по клиенту{мопназв}. Кластер — «{кластер}». Подскажите, пожалуйста, к кому направить.\n{ссылка}' }
  ];

  // Пинги.
  //   suggest: 'leadcontent' (лид контента → продакт кластера), 'dz' (проверяющие),
  //            'diploma' (всегда Антон Трепко), 'pkk' (передача клиента МОПу/РОПу, выбор ситуации), 'none'
  //   linkKind: 'notion' | 'admin' (автозаполн. из поля АДМИНКА) | 'asana' | 'amo' (автозаполн. номером сделки)
  //   linkLabel: слово-метка перед ссылкой (в Телеграм-версии становится кликабельным)
  //   {тег} {метка+ссылка} {моп} {курс} {кластер} {мопназв} {цитата} {имя} {email} {телефон} — подставляются.
  const PINGS = [
    { id: 'question', title: 'Завис вопрос', suggest: 'leadcontent', linkKind: 'notion', linkLabel: 'Вопрос',
      text: '{тег}\nПривет! Подвис вопрос от студента — посмотри, пожалуйста.\n{ссылка}',
      textNoResp: '{тег}\nПривет! Подвис вопрос от студента, ответственного нет — посмотри, пожалуйста.\n{ссылка}' },
    { id: 'dz', title: 'Зависла проверка ДЗ', suggest: 'dz', linkKind: 'homework', linkLabel: 'Карточка ДЗ',
      text: '{тег}\nПривет! Подвисла проверка ДЗ — посмотри, пожалуйста.\n{ссылка}' },
    { id: 'sending', title: 'Задержка отправки диплома', suggest: 'diploma', linkKind: 'asana', linkLabel: 'Задача в Асане',
      text: '{тег}\nПривет! Подвисла отправка, задержка уже большая — возьми, пожалуйста, в ближайшую очередь.\n{ссылка}' },
    { id: 'pkk', title: 'Пинг в ПКК МОПу/РОПу', suggest: 'pkk', linkKind: 'amo', linkLabel: 'Сделка',
      subs: PKK_SUBS, text: PKK_SUBS[0].text },
    { id: 'lead', title: 'Новый лид', suggest: 'none', linkKind: 'none',
      text: '✳️ НОВЫЙ ЛИД ✳️\nВозьмите в работу, пожалуйста.\n\nСообщение клиента:\n«{цитата}»\n\n{имя}\n{email}\n{телефон}' }
  ];

  /* ==================== ЧТЕНИЕ КОНТЕКСТА ==================== */
  function caseUrl() { return location.href.split('?')[0].split('#')[0]; }

  function sidebarValue(labelRe) {
    const labs = document.querySelectorAll('.right_info_panels *, #info_panel_wrap *, .info_panel_nano *');
    for (const el of labs) {
      const t = (el.textContent || '').trim();
      if (t.length > 40 || !labelRe.test(t)) continue;
      // значение — в следующем элементе или в родителе после лейбла
      let v = el.nextElementSibling && el.nextElementSibling.textContent;
      if (!v && el.parentElement) v = el.parentElement.textContent.replace(t, '');
      v = (v || '').replace(/\s+/g, ' ').trim();
      if (v && v !== '—' && v !== '-') return v;
    }
    return '';
  }

  function readCourse() { return sidebarValue(/^курс$/i); }

  function readUser() {
    return {
      name: sidebarValue(/^(полное имя|имя)$/i),
      email: sidebarValue(/^(email|e-mail|email-адрес|почта)$/i),
      phone: sidebarValue(/^(телефон|phone)$/i)
    };
  }

  function clientMsgs() {
    // сообщения клиента в переписке OmniDesk: li[id^="message_"] .js_only_text_orig,
    // клиентские — обычно без класса менеджера/бота
    const items = document.querySelectorAll('li[id^="message_"]');
    const res = [];
    items.forEach(function (li) {
      const c = (li.className || '') + ' ' + ((li.querySelector('.chat_msg_wrap') || {}).className || '');
      if (/manager|staff|bot|system|note|_ai|robot/i.test(c)) return;
      const t = li.querySelector('.js_only_text_orig') || li.querySelector('.js_only_text');
      const txt = (t ? t.textContent : '').replace(/\s+/g, ' ').trim();
      if (txt && !/^https?:\/\/\S+$/.test(txt)) res.push(txt);
    });
    return res;
  }
  function lastClientMsg() { const m = clientMsgs(); return m[m.length - 1] || ''; }
  function firstClientMsg() { const m = clientMsgs(); return m[0] || ''; }

  // Все сделки, ссылки на которые есть на странице кейса, в порядке появления в DOM
  // (обычно это порядок «последние сделки» в амо-виджете — то есть по свежести, НЕ по тому,
  // какая из них реально успешная). Дедуп по номеру.
  function amoDealNums() {
    const ids = [];
    const num = sidebarValue(/amocrm/i);
    const m0 = (num || '').match(/\d{5,}/);
    if (m0) ids.push(m0[0]);
    Array.from(document.querySelectorAll('a[href*="/leads/detail/"]')).forEach(function (a) {
      const m = a.href.match(/leads\/detail\/(\d+)/);
      if (m && ids.indexOf(m[1]) === -1) ids.push(m[1]);
    });
    return ids;
  }
  function amoDealNum() {
    return amoDealNums()[0] || '';
  }

  function amoContactId() {
    const a = document.querySelector('a[href*="amocrm.ru/contacts/detail/"]');
    const m = a && a.href.match(/contacts\/detail\/(\d+)/);
    return m ? m[1] : '';
  }

  // OmniDesk в карточке кейса показывает только несколько «последних» сделок клиента — нужная
  // (та, что реально оплачена) может быть старше и в этот список не попасть, если после неё было
  // ещё обращение/лид. Поэтому дополнительно тянем ПОЛНЫЙ список сделок контакта через API амо
  // (как во вкладке «Сделки» карточки контакта) и объединяем со сделками, видимыми на странице.
  async function amoAllDealIds() {
    const ids = amoDealNums();
    const contactId = amoContactId();
    if (contactId) {
      try {
        const j = await gmFetch('https://eduson.amocrm.ru/api/v4/contacts/' + contactId + '?with=leads');
        const leads = (j && j._embedded && j._embedded.leads) || [];
        leads.forEach(function (l) {
          const id = String(l.id);
          if (ids.indexOf(id) === -1) ids.push(id);
        });
      } catch (e) { /* не получилось достучаться до контакта — работаем со сделками со страницы */ }
    }
    return ids;
  }
  function amoLink() {
    const n = amoDealNum();
    return n ? ('https://eduson.amocrm.ru/leads/detail/' + n) : '';
  }

  function adminLink() {
    const a = Array.from(document.querySelectorAll('.right_info_panels a[href*="eduson.tv/admin"], #info_panel_wrap a[href*="eduson.tv/admin"]'))[0];
    if (a) return a.href;
    const v = sidebarValue(/^админк/i);
    return /^https?:\/\//.test(v) ? v : '';
  }

  function autoLink(kind) {
    if (kind === 'amo') return amoLink();
    if (kind === 'admin') return adminLink();
    return ''; // notion, asana, homework — вписывает куратор
  }

  /* ---------- amoCRM: имя МОП по сделке ---------- */
  function gmFetch(url) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET', url: url, timeout: 15000,
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' },
        onload: function (res) {
          if (res.status === 200) {
            try { resolve(JSON.parse(res.responseText)); } catch (e) { reject(new Error('bad-json')); }
          } else if (res.status === 204) { resolve({}); }
          else if (res.status === 401 || res.status === 403) { reject(new Error('NOAUTH')); }
          else { reject(new Error('http-' + res.status)); }
        },
        onerror: function () { reject(new Error('net')); },
        ontimeout: function () { reject(new Error('timeout')); }
      });
    });
  }
  // Кто продал сделку. Источники по надёжности:
  //  1) заметка «Коллега <Имя> продал курс…» — фактическая запись о продаже (как у Возврат-мастера);
  //  2) поле сделки «УР МОП» / «Первый Менеджер» / «Менеджер КЦ».
  // Никаких догадок (по «Лид получил» / ответственному — там часто не тот). Возвращает { name, sure, err }.
  // rank оценивает надёжность источника: 3 = явная заметка «Коллега … продал», 2 = поле
  // «УР МОП»/«Первый Менеджер» (реальный продавец), 1 = «Менеджер КЦ» (колл-центр, не всегда
  // тот, кто вёл продажу — самый слабый сигнал, берём только если ничего лучше не нашлось).
  async function fetchMopName(dealNum, _depth) {
    _depth = _depth || 0;
    if (!dealNum) return { name: '', sure: false, err: 'no-deal', rank: 0, dealNum: '' };
    const base = 'https://eduson.amocrm.ru';

    // 1) заметка о продаже + попутно ищем заметку-ссылку на «основную/исходную сделку»
    let parentFromNote = '';
    try {
      const j = await gmFetch(base + '/api/v4/leads/' + dealNum + '/notes?filter[note_type]=common&order[id]=desc&limit=250');
      const notes = ((j && j._embedded) || {}).notes || [];
      for (const n of notes) {
        const t = (n.params && (n.params.text || n.params.message)) || '';
        const m = t.match(/Коллега\s+(.+?)\s+продал/i);
        if (m) return { name: m[1].replace(/["'«».,]+/g, '').replace(/\s+/g, ' ').trim(), sure: true, err: '', rank: 3, dealNum: dealNum };
        if (!parentFromNote) {
          const p = t.match(/(?:основн\w*|исходн\w*)\s*сделк\w*[^\d]*(\d{6,})/i);
          if (p) parentFromNote = p[1];
        }
      }
    } catch (e) { if (e.message === 'NOAUTH') return { name: '', sure: false, err: 'NOAUTH', rank: 0, dealNum: dealNum }; }

    // 2) поле сделки
    let l;
    try { l = await gmFetch(base + '/api/v4/leads/' + dealNum); }
    catch (e) { return { name: '', sure: false, err: e.message, rank: 0, dealNum: dealNum }; }
    const cf = (l && l.custom_fields_values) || [];
    const fieldVal = function (re) {
      const f = cf.find(function (x) { return re.test(x.field_name || ''); });
      const v = f && f.values && f.values[0] && f.values[0].value;
      return (typeof v === 'string' && /[а-яёa-z]/i.test(v)) ? v.replace(/\s+/g, ' ').trim() : '';
    };
    const mopStrong = fieldVal(/^ур\s*моп$/i) || fieldVal(/первый\s*менеджер/i);
    if (mopStrong) return { name: mopStrong, sure: true, err: '', rank: 2, dealNum: dealNum };
    const mopWeak = fieldVal(/менеджер\s*кц/i);

    // 3) «Автосделка / Апгрейд / второй платёж» без своих данных о продаже — данные о МОПе
    // ищем в исходной сделке: либо через поле «ID старой сделки», либо через заметку-ссылку
    // «Основная сделка: …» (амо иногда пишет её, а собственного поля нет).
    if (_depth < 2) {
      const oldF = cf.find(function (x) { return /id\s*стар/i.test(x.field_name || ''); });
      const oldRaw = oldF && oldF.values && oldF.values[0] && String(oldF.values[0].value || '');
      const oldId = (oldRaw && oldRaw.match(/\d{6,}/) && oldRaw.match(/\d{6,}/)[0]) || parentFromNote;
      if (oldId && oldId !== String(dealNum)) {
        const r = await fetchMopName(oldId, _depth + 1);
        if (r.name) return r;
      }
    }

    if (mopWeak) return { name: mopWeak, sure: true, err: '', rank: 1, dealNum: dealNum };
    return { name: '', sure: false, err: '', rank: 0, dealNum: dealNum };
  }

  // Сделка, найденная первой на странице, часто не та, по которой реально куплен курс
  // (LOST-сделка, «второй платёж», автосделка апгрейда — все они попадают в «последние сделки»
  // раньше настоящей успешной продажи). Поэтому опрашиваем ВСЕ сделки со страницы и берём
  // ответ с самым надёжным источником (rank), а не первый попавшийся.
  async function resolveMopForCase() {
    const ids = (await amoAllDealIds()).slice(0, 10);
    if (!ids.length) return { name: '', sure: false, err: 'no-deal', rank: 0, dealNum: '' };
    const results = await Promise.all(ids.map(function (id) {
      return fetchMopName(id).catch(function (e) { return { name: '', sure: false, err: e.message, rank: 0, dealNum: id }; });
    }));
    let best = results.reduce(function (a, b) { return (b.rank || 0) > (a.rank || 0) ? b : a; });
    // При равной надёжности «Автосделка» (создаётся сама, цена 0) не должна побеждать настоящую сделку:
    // из всех равных берём ту, что не автосделка, с ценой и по возможности успешно закрытую.
    const tied = results.filter(function (r) { return r.name && r.rank === best.rank; });
    if (tied.length > 1) {
      const info = await Promise.all(tied.map(function (r) {
        return gmFetch('https://eduson.amocrm.ru/api/v4/leads/' + r.dealNum).then(function (l) {
          const score = (/автосделк/i.test(l.name || '') ? 0 : 4) + (l.price > 0 ? 2 : 0) + (l.status_id === 142 ? 1 : 0);
          return { r: r, score: score };
        }).catch(function () { return { r: r, score: -1 }; });
      }));
      best = info.reduce(function (a, b) { return b.score > a.score ? b : a; }).r;
    }
    if (!best.name) {
      const noauth = results.find(function (r) { return r.err === 'NOAUTH'; });
      if (noauth) return noauth;
    }
    return best;
  }

  function detectCluster(course) {
    const c = (course || readCourse() || '').toLowerCase().replace(/ё/g, 'е');
    if (!c) return null;
    let best = null, bestLen = 0;
    for (const name in CLUSTERS) {
      for (const k of CLUSTERS[name].kw) {
        if (c.indexOf(k) !== -1 && k.length > bestLen) { best = name; bestLen = k.length; }
      }
    }
    return best;
  }

  // Поле «Кластер» самой сделки в амо (короткий код) → наш кластер. Надёжнее, чем угадывать по курсу.
  const AMO_CLUSTER_MAP = {
    'hr': 'HR и психология',
    'it': 'IT и Аналитика', 'аналитика': 'IT и Аналитика',
    'финансы': 'Финансы',
    'маркетинг': 'Маркетинг и дизайн', 'дизайн': 'Маркетинг и дизайн', 'маркетинг и дизайн': 'Маркетинг и дизайн',
    'менеджмент': 'Менеджмент',
    'бухгалтерия': 'Бухгалтерия', 'бухучет': 'Бухгалтерия',
    'мпп': 'МПП (маркетплейсы, проекты, продакт)',
    'ресейл': 'Ресейл',
    'детские курсы': 'Детские курсы', 'детские': 'Детские курсы',
    'отраслевое управление': 'Отраслевое управление', 'отраслевое': 'Отраслевое управление'
  };
  async function clusterFromAmoDeal(dealNum) {
    if (!dealNum) return null;
    let l;
    try { l = await gmFetch('https://eduson.amocrm.ru/api/v4/leads/' + dealNum); }
    catch (e) { return null; }
    const cf = (l && l.custom_fields_values) || [];
    const f = cf.find(function (x) { return /^кластер$/i.test(x.field_name || ''); });
    const raw = f && f.values && f.values[0] && String(f.values[0].value || '').toLowerCase().replace(/ё/g, 'е').trim();
    if (!raw) return null;
    return AMO_CLUSTER_MAP[raw] || null;
  }

  /* ==================== ПОДСТАНОВКА В ПИНГ ==================== */
  // Кого предложить в выборе тега.
  function suggestTags(ping, cluster) {
    if (ping.suggest === 'dz') {
      const gd = [];
      DZ_GD_GROUPS.forEach(function (g) {
        g.rows.forEach(function (d) { if (d.tag) gd.push({ label: d.name, tag: d.tag }); });
      });
      return [{ label: DZ_DEFAULT.name, tag: DZ_DEFAULT.tag }]
        .concat(DZ_REVIEWERS.map(function (d) { return { label: d.name, tag: d.tag }; }))
        .concat(gd);
    }
    if (ping.suggest === 'diploma') {
      return [{ label: DIPLOMA_OWNER.name + ' — ответственный по дипломам', tag: DIPLOMA_OWNER.tag }];
    }
    if (ping.suggest === 'leadcontent') {
      if (!cluster || !CLUSTERS[cluster]) return [];
      const c = CLUSTERS[cluster];
      const r = [];
      if (c.lead) r.push({ label: 'Лид контента · ' + c.lead.name, tag: c.lead.tag });
      r.push({ label: 'Продакт · ' + c.product.name, tag: c.product.tag });
      return r;
    }
    return [];
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Возвращает { plain, html } — html-версия делает слово-метку кликабельной (для вставки в Telegram Desktop).
  function pingFill(ping, tag, link, mop, noResp, extra) {
    extra = extra || {};
    const u = readUser();
    const quote = ping.id === 'lead' ? (firstClientMsg() || lastClientMsg()) : lastClientMsg();
    const lbl = ping.linkLabel || 'Ссылка';
    // «Завис вопрос» без ответственного — отдельный текст (см. ping.textNoResp).
    // Для ПКК текст задаётся выбранной ситуацией (extra.baseText).
    const baseText = extra.baseText || ((noResp && ping.textNoResp) ? ping.textNoResp : ping.text);
    const linkPlain = link ? (lbl + ': ' + link) : (lbl + ': {вставь ссылку}');
    const linkHtml = link
      ? ('<a href="' + escapeHtml(link) + '">' + escapeHtml(lbl) + '</a>')
      : (escapeHtml(lbl) + ': {вставь ссылку}');

    function build(linkPart) {
      return baseText
        .replace('{тег}', tag || '{тег}')
        .replace('{ссылка}', linkPart)
        .replace('{моп}', mop || '{имя МОП}')
        .replace('{курс}', extra.course || '{курс}')
        .replace('{кластер}', extra.cluster || '{кластер}')
        .replace('{мопназв}', extra.mopName ? (' (' + extra.mopName + ')') : '')
        .replace('{цитата}', quote || '{цитата из сообщения}')
        .replace('{имя}', u.name || '{имя}')
        .replace('{email}', u.email || '{email}')
        .replace('{телефон}', u.phone || '{телефон}');
    }
    // Карточка висит без ответа > 15 дней — строка-тревога первой, тег и текст на одной строке.
    const alertTxt = extra.alertDays ? (ruDays(extra.alertDays) + '🚨🚨🚨') : '';
    function withAlert(s, bold) {
      if (!alertTxt) return s;
      const line = bold ? ('<b>' + alertTxt + '</b>') : alertTxt;
      const p = s.split('\n');           // [0]=тег, [1]=приветствие, [2..]=ссылка
      return line + '\n\n' + p[0] + ' ' + p.slice(1).join('\n');
    }
    const html = withAlert(escapeHtml(build('@@LINK@@')).replace('@@LINK@@', linkHtml), true).replace(/\n/g, '<br>');
    return { plain: withAlert(build(linkPlain), false), html: html };
  }
  function ruDays(n) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return n + ' дней';
    if (b === 1) return n + ' день';
    if (b >= 2 && b <= 4) return n + ' дня';
    return n + ' дней';
  }

  /* ==================== UI ==================== */
  function copyText(t) {
    try { GM_setClipboard(t); } catch (e) {
      try { navigator.clipboard.writeText(t); } catch (e2) {}
    }
  }

  // Копирует и обычный текст, и html (Telegram Desktop сохраняет кликабельную ссылку).
  function copyRich(plain, html) {
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        navigator.clipboard.write([new window.ClipboardItem({
          'text/plain': new Blob([plain], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        })]).catch(function () { copyText(plain); });
        return;
      }
    } catch (e) {}
    copyText(plain);
  }

  let toastTimer = null;
  function toast(msg, ms) {
    let box = document.getElementById('curator-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'curator-toast';
      box.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:2147483647;max-width:320px;background:#fff;color:#1F2937;padding:10px 14px;border:1px solid #E5E7EB;border-left:5px solid ' + ACC + ';border-radius:12px;font:600 12px/1.5 ' + FONT + ';white-space:pre-wrap;box-shadow:0 12px 36px rgba(15,23,42,.22);';
      document.body.appendChild(box);
    }
    box.textContent = msg;
    box.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.style.display = 'none'; }, ms || 2600);
  }

  function elt(tag, css, text) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }

  // Тонкая полоса-прогресс. .osc() — бегунок (неизвестно сколько), .set(d,total) — точный %,
  // .done() / .fail() — цвет + стоп. Вставлять .el в панель.
  function miniBar() {
    const el = elt('div', 'height:6px;background:#EEF2F7;border-radius:999px;overflow:hidden;margin:5px 0 2px;');
    const fill = elt('div', 'height:100%;width:20%;margin-left:0;background:' + ACC + ';border-radius:999px;transition:width .25s,margin-left .2s;');
    el.appendChild(fill);
    let timer = 0, phase = 0;
    const stop = function () { clearInterval(timer); timer = 0; };
    return {
      el: el,
      osc: function () { stop(); phase = 0; fill.style.width = '30%'; timer = setInterval(function () { phase = (phase + 1) % 40; const p = phase < 20 ? phase : 40 - phase; fill.style.marginLeft = (p * 3.5) + '%'; }, 90); },
      set: function (d, total) { stop(); fill.style.marginLeft = '0'; fill.style.width = Math.max(4, Math.min(100, total > 0 ? d / total * 100 : 0)) + '%'; },
      done: function () { stop(); fill.style.marginLeft = '0'; fill.style.width = '100%'; fill.style.background = '#16A34A'; },
      fail: function () { stop(); fill.style.marginLeft = '0'; fill.style.width = '100%'; fill.style.background = '#DC2626'; },
      stop: stop
    };
  }

  // Держим панель в пределах экрана и подгоняем высоту под свободное место снизу.
  // Минимальная полезная высота панели. Раньше top ограничивался только «vh-44» (чтобы
  // не пропала шапка), а maxHeight снизу — «не меньше 160» — если top оказывался в нижних
  // ~170px экрана, эти два ограничения конфликтовали и низ панели вылезал за монитор
  // (особенно заметно на длинных вкладках вроде «Прогресс 80» с разделами + растущим логом).
  // Теперь top дополнительно ограничен так, чтобы под панелью всегда было место под PANEL_MIN_H.
  const PANEL_MIN_H = 160;
  function clampPanel(box) {
    const w = box.offsetWidth || 336;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = parseFloat(box.style.left);
    if (!isFinite(left)) {
      const r = box.getBoundingClientRect();
      left = r.left;
    }
    left = Math.max(6, Math.min(left, vw - w - 6));
    let top = parseFloat(box.style.top);
    if (!isFinite(top)) top = 64;
    top = Math.max(6, Math.min(top, vh - PANEL_MIN_H - 12));
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    box.style.right = 'auto';
    box.style.maxHeight = Math.max(PANEL_MIN_H, vh - top - 12) + 'px';
  }

  // Панель можно таскать за шапку; позиция запоминается (curatorPanelPos).
  function makePanelDraggable(box, handle) {
    let sx, sy, ox, oy, drag = false;
    handle.addEventListener('mousedown', function (e) {
      if (e.target && e.target.closest && e.target.closest('[data-hp-close]')) return; // крестик закрытия
      drag = true;
      const r = box.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!drag) return;
      const w = box.offsetWidth || 336;
      let nx = ox + (e.clientX - sx), ny = oy + (e.clientY - sy);
      nx = Math.max(6, Math.min(nx, window.innerWidth - w - 6));
      ny = Math.max(6, Math.min(ny, window.innerHeight - PANEL_MIN_H - 12));
      box.style.left = nx + 'px'; box.style.top = ny + 'px'; box.style.right = 'auto';
      box.style.maxHeight = Math.max(PANEL_MIN_H, window.innerHeight - ny - 12) + 'px';
    });
    document.addEventListener('mouseup', function () {
      if (!drag) return;
      drag = false;
      try { GM_setValue('curatorPanelPos', JSON.stringify({ x: parseInt(box.style.left, 10), y: parseInt(box.style.top, 10) })); } catch (e) {}
    });
    const onResize = function () { if (document.body.contains(box)) clampPanel(box); };
    window.addEventListener('resize', onResize);
  }

  const PANEL_ID = 'curator-panel';
  function closePanel() {
    const p = document.getElementById(PANEL_ID);
    if (p) p.remove();
    document.removeEventListener('mousedown', outsideClose, true);
    if (typeof setCatOpen === 'function') setCatOpen(false);
  }
  function outsideClose(e) {
    const p = document.getElementById(PANEL_ID);
    if (!p) { document.removeEventListener('mousedown', outsideClose, true); return; }
    if (p.contains(e.target)) return;
    const b = document.getElementById('curator-tools-btn');
    if (b && b.contains(e.target)) return;
    closePanel();
  }
  function togglePanel() {
    if (document.getElementById(PANEL_ID)) { closePanel(); return; }
    document.body.appendChild(buildPanel());
    setTimeout(function () { document.addEventListener('mousedown', outsideClose, true); }, 0);
    if (typeof setCatOpen === 'function') setCatOpen(true);
  }

  /* ==================== ТРЕКИНГ ОТКРЫТИЙ ПАНЕЛИ ====================
     Наталья тестирует на себе (доступ к таблице потом даст тимлиду обычным шарингом Google-таблицы,
     без кода): кто и сколько раз открывал вкладки Хэлпера. Имя куратора смотрим САМИ — один раз читаем
     его профиль OmniDesk (staff/profile, поле #full_name_1, свой домен — обычный fetch без GM), а не
     спрашиваем. Если вдруг не нашли (профиль устроен иначе) — тогда спросим один раз сами и запомним.
     Запоминаем локально (GM_setValue), чтобы второй раз не ходить за профилем. Пишем через
     Google-форму (formResponse), как табло посланий. */
  const TRACK_FORM_ID = '1FAIpQLSccdINuowvzjGyK-XZDD2bBBbecYG3hN4diphiQzBKkKWuzNg';
  const TRACK_ENTRY_WHO = 'entry.2127510800';
  const TRACK_ENTRY_WHAT = 'entry.1222951321';
  function trackAskName() {
    const name = String(prompt('Как записать тебя в статистику открытий Хэлпера? (спрошу один раз, запомню)') || '').trim();
    if (name) GM_setValue('hp_curator_name', name);
    return name;
  }
  function trackCurator() {
    const saved = GM_getValue('hp_curator_name', '');
    if (saved) return Promise.resolve(saved);
    return fetch('https://eduson.omnidesk.ru/staff/profile/', { credentials: 'include' })
      .then(function (r) { return r.text(); })
      .then(function (html) {
        const m = html.match(/id="full_name_1"[^>]*value="([^"]*)"/i);
        const name = (m && m[1]) ? m[1].trim() : '';
        if (name) { GM_setValue('hp_curator_name', name); return name; }
        return trackAskName();
      })
      .catch(function () { return trackAskName(); });
  }
  function trackSend(what) {
    trackCurator().then(function (who) {
      if (!who) return;
      GM_xmlhttpRequest({
        method: 'POST', url: 'https://docs.google.com/forms/d/e/' + TRACK_FORM_ID + '/formResponse', timeout: 15000, anonymous: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        data: TRACK_ENTRY_WHO + '=' + encodeURIComponent(who) + '&' + TRACK_ENTRY_WHAT + '=' + encodeURIComponent(what),
        onload: function () {}, onerror: function () {}, ontimeout: function () {}
      });
    });
  }
  // Клики из основной части Хэлпера (магнит 🧲) приходят событием — у неё нет доступа к trackSend.
  document.addEventListener('eduson-track', function (e) { if (e && e.detail) trackSend(String(e.detail)); });

  /* ==================== РЕЙТИНГ УРОКОВ «ПРОГРЕСС 80» ====================
     Каждая «подтяжка» (завершение урока кнопкой «Прогресс 80») записывается в ту же Google-форму, что и
     трекинг открытий: в колонку «Открыл» уходит строка «ПОДТЯЖКА|<ссылка на урок>|<ссылка на обращение>|<название>».
     В таблице эти строки видны на вкладке «Прогресс» (столбцы «Ссылка на урок», «Ссылка на Омни»).
     Рейтинг считается по ВСЕМ кураторам: Хэлпер читает эти строки обратно (gviz, таблица открыта по ссылке)
     и поднимает чаще подтягиваемые уроки выше в списке; новые уроки (которых нет в списке Натальи),
     по которым подтяжка была, сами попадают в список (если они есть в программе студента). Числа в Хэлпере
     не показываем. */
  const PROG_SHEET_ID = '1UeBoDeSzw37BlwkakaaZoD4O1nraAeEiXEYNi3rJoMQ';
  const PROG_ANS_SHEET = 'Ответы на форму (1)';
  const PROG_TAG = 'ПОДТЯЖКА|';
  function progLogSend(id, name) {
    id = String(id || '').trim();
    if (!/^\d{2,8}$/.test(id)) return;
    const post = function (nm) {
      const what = PROG_TAG + 'https://www.eduson.tv/admin/courses/' + id + '|' + location.href.split('#')[0] + '|' +
        String(nm || '').replace(/[|\r\n]+/g, ' ').trim();
      trackCurator().then(function (who) {
        GM_xmlhttpRequest({
          method: 'POST', url: 'https://docs.google.com/forms/d/e/' + TRACK_FORM_ID + '/formResponse', timeout: 15000, anonymous: true,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          data: TRACK_ENTRY_WHO + '=' + encodeURIComponent(who || '?') + '&' + TRACK_ENTRY_WHAT + '=' + encodeURIComponent(what),
          onload: function () {}, onerror: function () {}, ontimeout: function () {}
        });
        // счётчик в памяти — чтобы рейтинг обновился сразу, не дожидаясь таблицы
        try { const e = _progRating.map[id] || (_progRating.map[id] = { c: 0, n: nm || '' }); e.c++; if (nm) e.n = nm; } catch (er) { /* ignore */ }
      });
    };
    if (name) post(name);
    else fetchCourseName(id).then(post, function () { post(''); });
  }
  // {id: {c: сколько раз подтягивали, n: название}} по всем кураторам. Кэш 10 минут; при сбое — прошлый кэш.
  const _progRating = { t: 0, map: {}, busy: null };
  function progRatingLoad() {
    if (_progRating.t && Date.now() - _progRating.t < 600000) return Promise.resolve(_progRating.map);
    if (_progRating.busy) return _progRating.busy;
    const q = "select C where C starts with '" + PROG_TAG + "' limit 5000";
    const url = 'https://docs.google.com/spreadsheets/d/' + PROG_SHEET_ID + '/gviz/tq?tqx=out:json&sheet=' + encodeURIComponent(PROG_ANS_SHEET) +
      '&tq=' + encodeURIComponent(q) + '&_=' + Date.now();
    _progRating.busy = new Promise(function (resolve) {
      GM_xmlhttpRequest({
        method: 'GET', url: url, timeout: 15000, anonymous: true,
        onload: function (res) {
          let map = null;
          try {
            const m = String(res.responseText || '').match(/setResponse\(([\s\S]*)\)\s*;?\s*$/);
            const j = JSON.parse(m && m[1]);
            if (j && j.status === 'ok' && j.table) {
              map = {};
              (j.table.rows || []).forEach(function (r) {
                const v = r.c && r.c[0] && r.c[0].v;
                if (typeof v !== 'string') return;
                const p = v.split('|');
                const idm = /\/courses\/(\d+)/.exec(p[1] || '');
                if (!idm) return;
                const e = map[idm[1]] || (map[idm[1]] = { c: 0, n: '' });
                e.c++; if ((p[3] || '').trim()) e.n = p[3].trim();
              });
            }
          } catch (e) { map = null; }
          if (map) { _progRating.map = map; _progRating.t = Date.now(); }
          resolve(_progRating.map);
        },
        onerror: function () { resolve(_progRating.map); },
        ontimeout: function () { resolve(_progRating.map); }
      });
    }).then(function (m) { _progRating.busy = null; return m; });
    return _progRating.busy;
  }

  /* ==================== ТАБЛО ПОСЛАНИЙ ====================
     Вместо «Здесь могла быть ваша реклама»: анонимное послание коллег, ОДНО на всех, висит 30 минут.
     Хранилище — Google-таблица «Пожелания» (лист «Ответы на форму (1)», gid 2002619174, читается по ссылке
     без входа). Писать в неё можно только через Google-форму (formResponse без входа — имя нигде не
     сохраняется; в таблице только время + текст). Удалить плохое послание = удалить строку в таблице.
     Кто занял табло, решает ЧТЕНИЕ: идём по строкам по времени, строка принимается, если пришла вне
     30-минутного окна предыдущей принятой; остальные (успевшие в тот же момент) игнорируются. */
  const BOARD_SHEET_ID = '1phloFO1G7WZXgvIKmiL4PI6dZbJw9U6ptxPgtDkD-mQ';
  const BOARD_GID = '2002619174';
  const BOARD_FORM_ID = '1FAIpQLSeA-trxA3EZc2wBXHZXFYizGApUEpxTIX-4Fxa7RxZZyjKEhg';
  const BOARD_ENTRY = 'entry.942429302';
  const BOARD_WINDOW_MS = 30 * 60 * 1000;
  const BOARD_MAX = 130, BOARD_MIN = 3;
  const BOARD_TZ_H = 3;   // часовой пояс таблицы: Москва (UTC+3, без перевода часов)
  const BOARD_TICK_MS = 20000, BOARD_FRESH_MS = 55000;
  const BOARD_HINTS = ['Поблагодари коллегу, который выручил сегодня…', 'Пожелай всем лёгкой смены и крепких нервов…',
    'Поддержи того, у кого сегодня сложный день…', 'Расскажи, что порадовало тебя на этой неделе…'];
  const BOARD_PAW = ['M14.7 13.5c-1.1 -2 -1.441 -2.5 -2.7 -2.5c-1.259 0 -1.736 .755 -2.836 2.747c-.942 1.703 -2.846 1.845 -3.321 3.291c-.097 .265 -.145 .677 -.143 .962c0 1.176 .787 2 1.8 2c1.259 0 3 -1 4.5 -1s3.241 1 4.5 1c1.013 0 1.8 -.823 1.8 -2c0 -.285 -.049 -.697 -.146 -.962c-.475 -1.451 -2.512 -1.835 -3.454 -3.538z',
    'M20.188 8.082a1.039 1.039 0 0 0 -.406 -.082h-.015c-.735 .012 -1.56 .75 -1.993 1.866c-.519 1.335 -.28 2.7 .538 3.052c.129 .055 .267 .082 .406 .082c.739 0 1.575 -.742 2.011 -1.866c.516 -1.335 .273 -2.7 -.54 -3.052z',
    'M9.474 9c.055 0 .109 0 .163 -.011c.944 -.128 1.533 -1.346 1.32 -2.722c-.203 -1.297 -1.047 -2.267 -1.932 -2.267c-.055 0 -.109 0 -.163 .011c-.944 .128 -1.533 1.346 -1.32 2.722c.204 1.293 1.048 2.267 1.933 2.267z',
    'M16.456 6.733c.214 -1.376 -.375 -2.594 -1.32 -2.722a1.164 1.164 0 0 0 -.162 -.011c-.885 0 -1.728 .97 -1.93 2.267c-.214 1.376 .375 2.594 1.32 2.722c.054 .007 .108 .011 .162 .011c.885 0 1.73 -.974 1.93 -2.267z',
    'M5.69 12.918c.816 -.352 1.054 -1.719 .536 -3.052c-.436 -1.124 -1.271 -1.866 -2.009 -1.866c-.14 0 -.277 .027 -.407 .082c-.816 .352 -1.054 1.719 -.536 3.052c.436 1.124 1.271 1.866 2.009 1.866c.14 0 .277 -.027 .407 -.082z'];

  /* Реакции на послание. Пишутся той же формой, отдельной строкой «⟦реакция⟧ <время послания> <смайл>»;
     при чтении такие строки НЕ считаются посланиями (не занимают табло), а складываются в счётчики.
     Послание опознаём по его времени из таблицы (одинаково у всех кураторов). Одну реакцию каждого вида
     на одно послание — помним у себя (GM_setValue), что уже ставили. */
  const BOARD_REACT_TAG = '⟦реакция⟧';
  const BOARD_REACTS = ['😻', '😹', '🙀', '😿'];
  const BOARD_REACT_KEY = 'hp_board_reacted';

  // общий кэш между открытиями панели: rows — строки таблицы, skew — серверное «сейчас» минус локальное
  // reacts — реакции из таблицы [{m: время послания, e: смайл}], pending — свои, ещё не долетевшие до таблицы
  const _board = { rows: null, reacts: [], pending: [], skew: 0, loadedAt: 0, err: false, mine: null, draft: '' };

  function boardStore(d) {
    _board.rows = d.rows; _board.reacts = d.reacts || []; _board.skew = d.skew; _board.loadedAt = Date.now(); _board.err = false;
    // своя реакция уже прочитана из таблицы (таблицу загрузили позже отправки) — больше не досчитываем её вручную
    _board.pending = _board.pending.filter(function (p) { return p.at > _board.loadedAt - 3000 && Date.now() - p.at < 120000; });
  }
  function boardReacted() {
    let o = {};
    try { o = JSON.parse(GM_getValue(BOARD_REACT_KEY, '{}')) || {}; } catch (e) { o = {}; }
    return o;
  }
  function boardMarkReacted(m, e, on) {
    const o = boardReacted();
    const cut = Date.now() - 24 * 3600000;   // старые послания давно ушли с табло — не храним
    Object.keys(o).forEach(function (k) { if (+k < cut) delete o[k]; });
    const list = o[m] || [];
    const i = list.indexOf(e);
    if (on && i < 0) list.push(e);
    if (!on && i >= 0) list.splice(i, 1);
    if (list.length) o[m] = list; else delete o[m];
    GM_setValue(BOARD_REACT_KEY, JSON.stringify(o));
  }
  function boardReactCount(m, e) {
    let n = 0;
    _board.reacts.forEach(function (r) { if (r.m === m && r.e === e) n++; });
    _board.pending.forEach(function (p) { if (p.m === m && p.e === e) n++; });
    return n;
  }

  function boardLen(s) { return Array.from(String(s || '')).length; }
  function boardClean(s) { return Array.from(String(s || '').replace(/\s+/g, ' ')).filter(function (ch) { const c = ch.charCodeAt(0); return c > 31 && c !== 127; }).join('').trim(); }
  function boardCut(s) { return Array.from(s).slice(0, BOARD_MAX).join(''); }

  // Читает таблицу (gviz JSON, последние 300 строк). → {rows:[{t,text}] по возрастанию времени, reacts, skew}
  function boardLoad() {
    const q = 'select A,B order by A desc limit 300';
    const url = 'https://docs.google.com/spreadsheets/d/' + BOARD_SHEET_ID + '/gviz/tq?tqx=out:json&gid=' + BOARD_GID +
      '&tq=' + encodeURIComponent(q) + '&_=' + Date.now();
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET', url: url, timeout: 15000, anonymous: true,
        onload: function (res) {
          if (res.status !== 200) { reject(new Error('код ' + res.status)); return; }
          const m = String(res.responseText || '').match(/setResponse\(([\s\S]*)\)\s*;?\s*$/);
          let j = null;
          try { j = JSON.parse(m && m[1]); } catch (e) { j = null; }
          if (!j || j.status !== 'ok' || !j.table) { reject(new Error('таблица ответила не так')); return; }
          const dh = /(?:^|\n)date:\s*(.+)/i.exec(res.responseHeaders || '');
          const srv = dh ? Date.parse(dh[1].trim()) : NaN;
          const rows = [], reacts = [];
          (j.table.rows || []).forEach(function (r) {
            const c = r.c || [];
            const dm = c[0] && typeof c[0].v === 'string' && c[0].v.match(/^Date\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)$/);
            const text = boardCut(boardClean(c[1] && c[1].v));
            if (!dm || !text) return;
            if (text.indexOf(BOARD_REACT_TAG) === 0) {
              const rm = text.slice(BOARD_REACT_TAG.length).trim().match(/^(\d+)\s+(.+)$/);
              if (rm && BOARD_REACTS.indexOf(rm[2]) >= 0) reacts.push({ m: +rm[1], e: rm[2] });
              return;
            }
            rows.push({ t: Date.UTC(+dm[1], +dm[2], +dm[3], +dm[4], +dm[5], +dm[6]) - BOARD_TZ_H * 3600000, text: text });
          });
          rows.sort(function (a, b) { return a.t - b.t; });
          resolve({ rows: rows, reacts: reacts, skew: isFinite(srv) ? srv - Date.now() : 0 });
        },
        onerror: function () { reject(new Error('сеть')); },
        ontimeout: function () { reject(new Error('долго не отвечает')); }
      });
    });
  }

  // Какое послание висит сейчас (или null): первая строка вне 30-минутного окна предыдущей принятой.
  function boardActive(rows, now) {
    let act = null;
    rows.forEach(function (r) {
      if (r.t > now + 60000) return;   // «из будущего» (часы) — не считаем
      if (!act || r.t >= act.t + BOARD_WINDOW_MS) act = r;
    });
    return act && now < act.t + BOARD_WINDOW_MS ? act : null;
  }

  function boardSend(text) {
    return new Promise(function (resolve) {
      GM_xmlhttpRequest({
        method: 'POST', url: 'https://docs.google.com/forms/d/e/' + BOARD_FORM_ID + '/formResponse', timeout: 15000, anonymous: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        data: BOARD_ENTRY + '=' + encodeURIComponent(text),
        onload: function (res) { resolve(res.status >= 200 && res.status < 400); },
        onerror: function () { resolve(false); },
        ontimeout: function () { resolve(false); }
      });
    });
  }

  function buildBoard() {
    const box = elt('div', 'margin-bottom:10px;');
    const SERIF = 'font-family:Georgia,"Times New Roman",serif;';
    const INK = '#0C447C', INK2 = '#44719C', INK3 = '#5B82A8';   // «Синий» (основной / подпись / время)
    let mode = 'view';      // 'view' | 'write'
    let sending = false, showOk = false;
    let phTimer = 0;

    const nowMs = function () { return Date.now() + (_board.skew || 0); };
    const current = function () {
      const act = _board.rows ? boardActive(_board.rows, nowMs()) : null;
      if (act) return act;
      // только что отправили, а таблица ещё не обновилась — показываем своё
      if (_board.mine && nowMs() - _board.mine.t < 60000) return _board.mine;
      return null;
    };

    const mkPaw = function () {
      const d = elt('div', 'flex:none;width:30px;height:30px;border-radius:50%;background:#DCEEF7;color:' + ACC + ';display:flex;align-items:center;justify-content:center;');
      d.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        BOARD_PAW.map(function (d0) { return '<path d="' + d0 + '"/>'; }).join('') + '</svg>';
      return d;
    };
    // Кот из файла Натальи (cat-svgrepo-com.svg, viewBox 512×512) после текста пустого табло — заливка цвета Хэлпера (ACC).
    const BOARD_CAT_D = 'M463.46 37.008l-30.694 50.738-7.043-2.28c-27.146-8.797-71.525-7.15-97.6.11L321.22 87.5l-28.68-48.543c-33.63 69.254-32.264 117.56-14.79 148.574 18.71 33.208 57.378 49.09 99.117 48.574 48.743-.606 88.968-19.665 107.035-54.194 16.918-32.332 15.684-80.456-20.443-144.902zM323.935 137.594c18.45.1 29.36 15.338 31.462 36.644-37.11 17.91-53.963 3.398-61.173-26.545 11.382-7.063 21.324-10.144 29.71-10.1zm109.26 0c8.385-.045 18.328 3.036 29.71 10.1-7.21 29.942-24.064 44.454-61.174 26.544 2.104-21.306 13.014-36.545 31.463-36.644zm-293.553 50.96c-1.226-.01-2.446-.003-3.66.018-30.175.536-56.142 10.59-75.743 26.574-43.444 35.43-57.27 100.752-12.824 166.192 20.293 33.995 44.432 54.24 70.797 64.187 32.85 12.395 66.655 8.823 99.94 4.114 33.284-4.71 65.854-10.63 96.896-8.42 31.04 2.212 62.09 10.18 90.505 41.165 19.374 21.125 46.887-1.627 23.82-24.156-35.024-34.207-72.527-47.42-109.377-50.04-36.85-2.62-72.2 4.698-104.207 9.228-32.007 4.53-60.272 6.552-84.558-2.61-14.39-5.43-28.308-14.802-41.55-31.142h351.744c13.673-52.293 14.867-106.368 1.873-142.072-19.765 8.49-42.412 12.9-66.2 13.197h-.002c-29.85.37-59.458-6.925-82.907-22.823-4.647 3.012-9.407 6.23-14.292 9.685l-5.734 4.057-5.49-4.382c-46.63-37.2-91.028-52.48-129.03-52.773z';
    const mkCat = function (size, va, ml) {
      const sz = size || 29;
      const s = elt('span', 'display:inline-block;vertical-align:' + (va === undefined ? -8 : va) + 'px;margin-left:' + (ml === undefined ? 8 : ml) + 'px;color:' + ACC + ';');
      s.innerHTML = '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="' + BOARD_CAT_D + '"/></svg>';
      return s;
    };
    const mkBtn = function (label, primary) {
      const b = elt('button', 'cursor:pointer;font:700 12px ' + FONT + ';padding:4px 12px;border-radius:8px;' +
        (primary ? 'background:' + ACC + ';color:#fff;border:1px solid ' + ACC + ';' : 'background:#fff;color:' + INK + ';border:1px solid #C2E1F2;'), label);
      b.type = 'button';
      return b;
    };

    function viewFree(inner) {
      // Вся фраза + конверт — строго в ОДНУ строку. Если шрифт на компьютере шире и не влезает,
      // уменьшаем размер шагами по 0,5px (не меньше 11px), пока не поместится.
      const ttl = elt('div', SERIF + 'font-size:14.5px;line-height:1.45;white-space:nowrap;overflow:hidden;', 'Здесь еще никто не мурчал');
      ttl.appendChild(mkCat());
      inner.appendChild(ttl);
      setTimeout(function () {
        if (!document.body.contains(ttl)) return;
        let fs = 14.5;
        while (ttl.scrollWidth > ttl.clientWidth + 1 && fs > 11) { fs -= 0.5; ttl.style.fontSize = fs + 'px'; }
      }, 0);
      const loading = !_board.rows && !_board.err;
      if (loading || _board.err) {
        inner.appendChild(elt('div', 'font-size:12px;margin:2px 0 0;color:' + INK2 + ';',
          loading ? 'Табло загружается…' : 'Табло сейчас не отвечает.'));
      } else {
        const b = mkBtn('✎ Помурчать', false);
        b.style.marginTop = '8px';
        b.onclick = function () { mode = 'write'; showOk = false; render(); };
        inner.appendChild(b);
      }
    }

    function viewMsg(inner, cur) {
      if (showOk) inner.appendChild(elt('div', 'font-size:12px;font-weight:800;color:#15803D;margin-bottom:5px;', '✓ Готово, послание на табло'));
      inner.appendChild(elt('div', SERIF + 'font-size:14.5px;line-height:1.5;font-style:italic;', cur.text));
      // подпись: «— твой» + голубой кот из SVG Натальи вместо слова «коллега»
      const sig = elt('div', 'text-align:right;font-size:12px;margin-top:4px;color:' + INK2 + ';', '— твой');
      sig.appendChild(mkCat(21, -6, 4));
      inner.appendChild(sig);
      if (!cur.tmp) inner.appendChild(reactRow(cur));
      const leftMs = Math.max(0, Math.min(BOARD_WINDOW_MS, cur.t + BOARD_WINDOW_MS - nowMs()));
      const mins = Math.max(1, Math.ceil(leftMs / 60000));
      const meta = elt('div', 'display:flex;align-items:center;gap:8px;margin-top:8px;font-size:11px;color:' + INK3 + ';');
      meta.appendChild(elt('span', 'white-space:nowrap;', 'следующее послание — через ' + mins + ' мин'));
      const track = elt('div', 'flex:1;min-width:20px;height:3px;border-radius:2px;background:#CFE3EE;');
      track.appendChild(elt('div', 'height:100%;border-radius:2px;background:' + ACC + ';width:' + Math.round(leftMs / BOARD_WINDOW_MS * 100) + '%;'));
      meta.appendChild(track);
      inner.appendChild(meta);
    }

    // Ряд реакций: 😻 😹 🙀 😿 со счётчиками. Своя уже поставленная — подсвечена и второй раз не жмётся.
    function reactRow(cur) {
      const mine = boardReacted()[cur.t] || [];
      const rowR = elt('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;');
      BOARD_REACTS.forEach(function (e) {
        const n = boardReactCount(cur.t, e);
        const on = mine.indexOf(e) >= 0;
        const b = elt('button', 'display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font:700 12px ' + FONT + ';' +
          'color:' + INK + ';line-height:20px;' + (on
            ? 'background:#D4ECF8;border:1px solid ' + ACC + ';cursor:default;'
            : 'background:#fff;border:1px solid #C2E1F2;cursor:pointer;'));
        b.type = 'button';
        b.appendChild(elt('span', 'font-size:14px;', e));
        if (n) b.appendChild(elt('span', '', String(n)));
        b.title = on ? 'Ты уже так отреагировал(а)' : 'Отреагировать';
        b.onclick = async function () {
          if (on) return;
          const p = { m: cur.t, e: e, at: Date.now() };
          boardMarkReacted(cur.t, e, true);
          _board.pending.push(p);
          render();
          const ok = await boardSend(BOARD_REACT_TAG + ' ' + cur.t + ' ' + e);
          if (!ok) {
            boardMarkReacted(cur.t, e, false);
            _board.pending = _board.pending.filter(function (x) { return x !== p; });
            if (mode === 'view') render();
            toast('Реакция не отправилась. Проверь интернет и попробуй ещё раз.', 5000);
            return;
          }
          setTimeout(refresh, 8000);
        };
        rowR.appendChild(b);
      });
      return rowR;
    }

    function writeUI(inner) {
      const ta = elt('textarea', 'width:100%;box-sizing:border-box;min-height:58px;resize:none;padding:8px 10px;border:1px solid #C2E1F2;border-radius:9px;font:600 13px/1.4 ' + FONT + ';color:' + INK + ';background:#fff;outline:none;');
      ta.rows = 2;
      ta.placeholder = BOARD_HINTS[0];
      ta.value = _board.draft || '';
      const err = elt('div', 'font-size:12px;color:#B91C1C;min-height:16px;margin-top:2px;');
      const cnt = elt('span', 'font-size:12px;flex:1;color:' + INK2 + ';');
      const upd = function () {
        let a = Array.from(ta.value);
        if (a.length > BOARD_MAX) { a = a.slice(0, BOARD_MAX); ta.value = a.join(''); }
        cnt.textContent = 'осталось ' + (BOARD_MAX - a.length);
        _board.draft = ta.value;
      };
      ta.oninput = function () { upd(); err.textContent = ''; };
      upd();
      let hi = 0;
      clearInterval(phTimer);
      phTimer = setInterval(function () {
        if (!document.body.contains(ta)) { clearInterval(phTimer); return; }
        if (!ta.value) { hi = (hi + 1) % BOARD_HINTS.length; ta.placeholder = BOARD_HINTS[hi]; }
      }, 2800);

      const cancel = mkBtn('Отмена', false);
      cancel.onclick = function () { if (sending) return; mode = 'view'; render(); };
      const send = mkBtn('Отправить', true);
      send.onclick = async function () {
        if (sending) return;
        const v = boardCut(boardClean(ta.value));
        if (boardLen(v) < BOARD_MIN) { err.textContent = 'Напиши хотя бы пару слов'; return; }
        sending = true; send.textContent = 'Отправляю…'; send.style.opacity = '.7';
        try {
          // перед отправкой — свежая проверка: вдруг табло только что заняли
          const d = await boardLoad();
          boardStore(d);
          const busy = boardActive(d.rows, nowMs());
          if (busy) {
            sending = false; mode = 'view'; render();
            toast('Табло только что заняли. Твой текст сохранён — напишешь, когда оно освободится.', 5000);
            return;
          }
          const ok = await boardSend(v);
          if (!ok) throw new Error('send');
          _board.mine = { t: nowMs(), text: v, tmp: true };
          boardApplyMail();              // конверт на коробке — сразу, не дожидаясь опроса
          _board.draft = '';
          sending = false; showOk = true; mode = 'view'; render();
          setTimeout(function () { showOk = false; if (mode === 'view') render(); }, 25000);
          setTimeout(refresh, 5000);
          setTimeout(refresh, 15000);
        } catch (e) {
          sending = false; send.textContent = 'Отправить'; send.style.opacity = '1';
          err.textContent = 'Не получилось отправить. Проверь интернет и попробуй ещё раз.';
        }
      };
      const acts = elt('div', 'display:flex;align-items:center;gap:8px;');
      acts.appendChild(cnt); acts.appendChild(cancel); acts.appendChild(send);
      inner.appendChild(ta); inner.appendChild(err); inner.appendChild(acts);
      inner.appendChild(elt('div', 'font-size:11px;margin-top:6px;color:' + INK3 + ';', 'Анонимно: имя нигде не сохраняется'));
    }

    function render() {
      clearInterval(phTimer);
      box.innerHTML = '';
      const inner = elt('div', 'flex:1;min-width:0;box-sizing:border-box;padding:9px 12px;border-radius:4px 12px 12px 12px;background:#EDF6FB;border:1px solid #C2E1F2;color:' + INK + ';');
      const cur = current();
      if (mode === 'write') writeUI(inner);
      else if (cur) viewMsg(inner, cur);
      else viewFree(inner);
      const row = elt('div', 'display:flex;gap:10px;align-items:flex-start;');
      row.appendChild(mkPaw());
      row.appendChild(inner);
      box.appendChild(row);
    }

    function refresh() {
      if (!document.body.contains(box)) return Promise.resolve();
      return boardLoad().then(function (d) {
        boardStore(d);
        // своё послание уже видно в таблице — «временное» больше не нужно
        if (_board.mine && d.rows.some(function (r) { return r.text === _board.mine.text; })) _board.mine = null;
      }).catch(function () { _board.err = true; }).then(function () {
        boardApplyMail();
        if (mode === 'view' && document.body.contains(box)) render();
      });
    }

    render();
    // панель ещё не в документе (её добавят сразу после сборки) — грузим на следующем такте
    if (Date.now() - _board.loadedAt > BOARD_FRESH_MS) setTimeout(refresh, 0);
    const tick = setInterval(function () {
      if (!document.body.contains(box)) { clearInterval(tick); clearInterval(phTimer); return; }
      if (Date.now() - _board.loadedAt > BOARD_FRESH_MS) refresh();
      else if (mode === 'view') render();
    }, BOARD_TICK_MS);
    return box;
  }

  /* ---------- Конверт на коробке кота ----------
     Пока на табло висит послание (чьё угодно, сколько бы раз ни открывали Хэлпер), на коробке кота-кнопки
     лежит голубой конверт — виден всегда. Табло тихо читаем раз в минуту (пока вкладка на виду); между
     опросами конверт ставит/убирает boardApplyMail() (её зовёт keepSynced вместе с ensureButton), считая
     по кэшу _board: он гаснет ровно тогда, когда истекли 30 минут. */
  const BOARD_POLL_MS = 60000;
  const BTN_TITLE = 'Пинги в Телеграм и справочник тегов';

  function boardHasMail() {
    if (_board.rows && boardActive(_board.rows, Date.now() + (_board.skew || 0))) return true;
    return !!(_board.mine && Date.now() - _board.mine.t < 60000);   // только что отправили, таблица ещё не обновилась
  }
  function boardApplyMail() {
    const btn = document.getElementById('curator-tools-btn');
    if (!btn) return;
    const has = boardHasMail();
    if (btn.classList.contains('hp-mail') !== has) btn.classList.toggle('hp-mail', has);
    const t = has ? BTN_TITLE + ' · на табло есть послание' : BTN_TITLE;
    if (btn.title !== t) btn.title = t;
  }

  function boardWatchOnce() {
    if (document.hidden) return Promise.resolve();
    return boardLoad().then(function (d) {
      boardStore(d);
    }).catch(function () { /* тихо: в следующий раз */ }).then(boardApplyMail);
  }

  let _boardWatchOn = false;
  function startBoardWatch() {
    if (_boardWatchOn) return;
    _boardWatchOn = true;
    setTimeout(boardWatchOnce, 4000);
    setInterval(boardWatchOnce, BOARD_POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Date.now() - _board.loadedAt > 30000) boardWatchOnce();
    });
  }

  let hpPanelTab = '';   // какая вкладка панели открыта сейчас ('Пинги' / 'Теги' / …)

  function buildPanel() {
    // Ширина фиксированная (384px с рамкой) — в неё помещаются все 6 вкладок в одну строку.
    // Высота — по содержимому вкладки (ручного ресайза нет: оставался пустой низ).
    const p = elt('div', 'position:fixed;z-index:2147483646;box-sizing:border-box;width:min(384px,calc(100vw - 20px));max-height:82vh;overflow-x:hidden;overflow-y:auto;' +
      'background:#fff;color:#1F2937;border:1px solid #E5E7EB;border-radius:14px;box-shadow:0 18px 48px rgba(15,23,42,.24);' +
      'font-family:' + FONT + ';padding:9px 11px;');
    p.id = PANEL_ID;

    // Не выпускаем нажатия клавиш из панели наружу — иначе горячие клавиши OmniDesk
    // (напр. русская «т» = физическая N = «новое обращение») срабатывают прямо во время
    // набора текста в наших полях и уводят со страницы.
    ['keydown', 'keypress', 'keyup'].forEach(function (t) {
      p.addEventListener(t, function (e) { e.stopPropagation(); }, false);
    });

    // позиция: запомненная или по умолчанию (правый верх)
    let pos = null;
    try { pos = JSON.parse(GM_getValue('curatorPanelPos') || 'null'); } catch (e) { pos = null; }
    if (pos && isFinite(pos.x) && isFinite(pos.y)) {
      p.style.left = pos.x + 'px';
      p.style.top = pos.y + 'px';
    } else {
      p.style.left = Math.max(6, window.innerWidth - 402) + 'px';
      p.style.top = '64px';
    }
    setTimeout(function () { clampPanel(p); }, 0);

    const head = elt('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;cursor:move;user-select:none;');
    const ttl = elt('div', 'font-weight:800;font-size:11.5px;color:' + ACC + ';letter-spacing:.1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;');
    ttl.appendChild(elt('span', '', '⠿ Хэлпер'));
    head.appendChild(ttl);
    const x = elt('span', 'cursor:pointer;color:#9CA3AF;font-size:15px;line-height:1;padding:2px 4px;', '✕');
    x.dataset.hpClose = '1';
    x.onclick = togglePanel;
    head.appendChild(x);
    p.appendChild(head);
    makePanelDraggable(p, head);
    p.appendChild(buildBoard());   // табло анонимных посланий (вместо «Здесь могла быть ваша реклама»)

    // вкладки — все 7 в одну строку
    const tabs = elt('div', 'display:flex;gap:4px;margin-bottom:8px;');
    const body = elt('div', '');
    // select(track) отдельно от клика: автооткрытие «Пинги» при открытии панели — это не выбор
    // куратора, трекать его как «открыл Пинги» не нужно (портит статистику), поэтому у автооткрытия
    // track=false, а у настоящего клика по вкладке — track=true.
    const mkTab = function (label, fn) {
      const b = elt('div', 'flex:1 1 auto;min-width:0;text-align:center;cursor:pointer;font-weight:800;font-size:10px;padding:6px 2px;border-radius:8px;border:1.5px solid ' + ACC_BD + ';color:' + ACC + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', label);
      const select = function (track) {
        Array.from(tabs.children).forEach(function (t) { t.style.background = '#fff'; t.style.color = ACC; });
        b.style.background = ACC; b.style.color = '#fff';
        hpPanelTab = label;
        body.innerHTML = '';
        fn(body);
        if (track) trackSend('Помощник: ' + label);
      };
      b.onclick = function () { select(true); };
      b.select = select;
      return b;
    };
    ensureSalesTeams();   // подтянуть актуальные команды продаж из Google-таблицы
    // список уроков — свой у каждого студента; сбрасываем только при смене чата (иначе теряем прогрев)
    if (lessonCache && lessonCache.caseId !== ((location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || '')) { lessonCache = null; _lectCache = {}; }
    const tPing = mkTab('Пинги', renderPings);
    const tQ = mkTab('Ноушен', renderQuestions);
    const tCourses = mkTab('Курсы', renderCourses);
    const tProg = mkTab('Прогресс', renderProgressTab);
    const tDoc = mkTab('Документ', renderDoc);
    const tHw = mkTab('ДЗ', renderHw);
    const tTag = mkTab('Теги', renderTags);
    tabs.appendChild(tPing);
    tabs.appendChild(tQ);
    tabs.appendChild(tCourses);
    tabs.appendChild(tProg);
    tabs.appendChild(tDoc);
    tabs.appendChild(tHw);
    tabs.appendChild(tTag);
    p.appendChild(tabs);
    p.appendChild(body);
    // Раньше при каждом открытии панели сразу раскрывались «Пинги» — Наталья попросила убрать
    // (лишний контент выскакивает сам, хотя она просто хотела открыть Хэлпер). Теперь панель
    // открывается пустой, без выбранной вкладки — контент показывается только по клику.
    body.appendChild(elt('div', 'text-align:center;color:#9CA3AF;font-weight:700;font-size:11.5px;padding:14px 6px;', 'Выбери вкладку выше'));
    return p;
  }

  function renderPings(body) {
    PINGS.forEach(function (ping) {
      const row = elt('div', 'border:1px solid #E5E7EB;border-radius:12px;padding:9px 11px;margin-bottom:7px;cursor:pointer;font-weight:800;font-size:12.5px;');
      row.textContent = ping.title;
      row.onclick = function () { showPingResult(body, ping); };
      row.onmouseenter = function () { row.style.borderColor = ACC_BD; row.style.background = '#F0F9FF'; };
      row.onmouseleave = function () { row.style.borderColor = '#E5E7EB'; row.style.background = '#fff'; };
      body.appendChild(row);
    });
  }

  const fieldLabel = 'font-size:10px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#9CA3AF;margin:10px 0 3px;';
  const inputCss = 'width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #D1D5DB;border-radius:9px;font:600 12.5px ' + FONT + ';color:#111827;background:#fff;';

  const LINK_META = {
    notion: { label: 'Ссылка на карточку Notion', ph: 'ссылка на карточку Notion' },
    admin: { label: 'Ссылка на карточку в админке', ph: 'https://www.eduson.tv/admin/…' },
    homework: { label: 'Ссылка на карточку ДЗ', ph: 'https://…eduson.tv/ru/dashboard/homework_attempts/…' },
    asana: { label: 'Ссылка на задачу в Asana', ph: 'ссылка на задачу в Asana' },
    amo: { label: 'Ссылка на сделку', ph: 'https://eduson.amocrm.ru/leads/detail/…' }
  };

  /* ==================== NOTION: статус карточки вопроса ==================== */
  // Ссылки на карточки «доски вопросов» лежат в переписке OmniDesk (заметки). Бывает несколько.
  function findNotionCards() {
    const nodes = document.querySelectorAll('a[href], .js_only_text_orig, .js_only_text, .chat_chat_win_note');
    const seen = {}, out = [];
    for (const n of nodes) {
      const s = (n.getAttribute && n.getAttribute('href')) || n.href || n.textContent || '';
      const re = /(?:app\.notion\.com|notion\.so|notion\.site)\/[a-z0-9%/_-]*?([0-9a-f]{32})/ig;
      let m;
      while ((m = re.exec(String(s)))) {
        const id = m[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
        if (seen[id]) continue;
        seen[id] = 1;
        out.push({ id: id, url: 'https://' + m[0] });
        if (out.length >= 4) return out;
      }
    }
    return out;
  }
  // API Notion сейчас на app.notion.com (не www.notion.so — там нет авторизации).
  function notionPost(path, bodyObj) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'POST', url: 'https://app.notion.com/api/v3/' + path, timeout: 15000,
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        data: JSON.stringify(bodyObj),
        onload: function (r) {
          if (r.status === 200) { try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(new Error('bad-json')); } }
          else if (r.status === 401 || r.status === 403) reject(new Error('NOAUTH'));
          else reject(new Error('http-' + r.status));
        },
        onerror: function () { reject(new Error('net')); },
        ontimeout: function () { reject(new Error('timeout')); }
      });
    });
  }
  function nUnwrap(rec) {
    let v = rec;
    for (let i = 0; i < 4; i++) {
      if (v && v.value && (v.value.id || v.value.schema || v.value.properties || v.value.name !== undefined)) return v.value;
      v = v && v.value;
    }
    return v;
  }
  // ru → латиница (для сверки имени из Notion с нашими справочниками)
  function ruLat(s) {
    const M = { 'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z','и':'i','й':'i','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'shch','ъ':'','ь':'','ы':'y','э':'e','ю':'iu','я':'ia' };
    return String(s).toLowerCase().replace(/[а-яё]/g, function (c) { return M[c] !== undefined ? M[c] : c; })
      .replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function ownerToTag(name) {
    if (!name) return null;
    const n = ruLat(name).split(' ').filter(Boolean).sort().join(' ');
    const pool = QUESTION_RESPONSIBLES
      .concat(CLUSTER_NAMES.map(function (c) { return CLUSTERS[c].lead; }).filter(Boolean))
      .concat(CLUSTER_NAMES.map(function (c) { return CLUSTERS[c].product; }));
    for (const p of pool) {
      if (ruLat(p.name).split(' ').filter(Boolean).sort().join(' ') === n) return p;
    }
    const nws = ruLat(name).split(' ').filter(Boolean);
    for (const p of pool) {
      const pws = ruLat(p.name).split(' ').filter(Boolean);
      if (pws.some(function (w) { return w.length > 4 && nws.indexOf(w) !== -1; })) return p;
    }
    return null;
  }
  // id текущего пользователя Notion (кто залогинен в браузере)
  async function notionMe() {
    try { const j = await notionPost('getSpaces', {}); return Object.keys(j || {})[0] || ''; }
    catch (e) { return ''; }
  }
  const _nUserCache = {};
  async function notionUserName(id) {
    if (!id) return '';
    if (_nUserCache[id] !== undefined) return _nUserCache[id];
    let name = '';
    try {
      const u = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'notion_user', id: id }, version: -1 }] });
      const nu = nUnwrap(((u.recordMap || {}).notion_user || {})[id]);
      name = (nu && nu.name) || '';
    } catch (e) { /* некритично */ }
    _nUserCache[id] = name;
    return name;
  }
  // → { status, done, ownerChecked, ownerId, createdBy, createdTime, days, err }
  async function notionCard(pageId) {
    let j;
    try { j = await notionPost('loadPageChunk', { pageId: pageId, limit: 30, cursor: { stack: [] }, chunkNumber: 0, verticalColumns: false }); }
    catch (e) { return { err: e.message === 'NOAUTH' ? 'нет входа в Notion' : 'не отвечает (' + e.message + ')' }; }
    const rm = j.recordMap || {};
    if (!rm.block || !rm.block[pageId]) return { err: 'нет данных — проверь вход в Notion' };
    const blk = nUnwrap(rm.block[pageId]);
    if (!blk || !blk.properties) return { err: 'карточка без свойств' };
    const collId = rm.collection && Object.keys(rm.collection)[0];
    const schema = collId && (nUnwrap(rm.collection[collId]) || {}).schema;
    if (!schema) return { err: 'схему не прочитала' };
    const out = {
      createdBy: blk.created_by_id || '',
      createdTime: blk.created_time || 0,
      days: blk.created_time ? Math.max(0, Math.floor((Date.now() - blk.created_time) / 86400000)) : null
    };
    const stKey = Object.keys(schema).find(function (k) { return /статус по вопросу/i.test(schema[k].name); });
    if (stKey) {
      const t = blk.properties[stKey];
      out.status = t && t[0] && t[0][0];
      out.done = /отправлять студенту|студент принял/i.test(out.status || '');
    }
    const owKey = Object.keys(schema).find(function (k) { return /оунер от контент/i.test(schema[k].name); });
    if (owKey) {
      out.ownerChecked = true;
      const m = JSON.stringify(blk.properties[owKey] || '').match(/"u","([0-9a-f-]{36})"/);
      if (m) out.ownerId = m[1];
    }
    return out;
  }

  // Комбо-поле: можно ВПИСАТЬ (список фильтруется) или выбрать мышкой из выпадашки.
  // rows: [{label, value}]. onPick(cb) — вызывается при вводе и при выборе.
  function combo(rows, ph, initial) {
    const wrap = elt('div', 'position:relative;');
    const inp = elt('input', inputCss + 'padding-right:26px;');
    inp.setAttribute('autocomplete', 'off');
    inp.placeholder = ph || '';
    if (initial != null) inp.value = initial;
    const caret = elt('span', 'position:absolute;right:8px;top:8px;padding:3px;color:#9CA3AF;font-size:9px;cursor:pointer;', '▼');
    const menu = elt('div', 'position:absolute;left:0;right:0;top:calc(100% + 2px);z-index:9;background:#fff;border:1px solid #D1D5DB;border-radius:9px;box-shadow:0 10px 28px rgba(15,23,42,.18);max-height:230px;overflow:auto;display:none;');
    wrap.appendChild(inp); wrap.appendChild(caret); wrap.appendChild(menu);
    let cb = null;
    function draw(filter) {
      menu.innerHTML = '';
      const f = String(filter || '').toLowerCase().replace(/ё/g, 'е');
      rows.forEach(function (r) {
        const hay = (r.label + ' ' + (r.value || '')).toLowerCase().replace(/ё/g, 'е');
        if (f && hay.indexOf(f) === -1) return;
        const it = elt('div', 'padding:7px 10px;font:600 12px ' + FONT + ';color:#111827;cursor:pointer;border-bottom:1px solid #F3F4F6;', r.label);
        it.onmouseenter = function () { it.style.background = '#F0F9FF'; };
        it.onmouseleave = function () { it.style.background = '#fff'; };
        it.onmousedown = function (e) {
          e.preventDefault();
          inp.value = r.value != null ? r.value : r.label;
          menu.style.display = 'none';
          if (cb) cb();
        };
        menu.appendChild(it);
      });
      menu.style.display = menu.children.length ? 'block' : 'none';
    }
    let justFocused = false;
    function openAll() { draw(''); }                 // клик по полю/каретке → ВЕСЬ список
    inp.onfocus = function () { justFocused = true; inp.select(); openAll(); };
    inp.onmouseup = function (e) { if (justFocused) { e.preventDefault(); justFocused = false; } };
    inp.onclick = function () { if (menu.style.display === 'none') openAll(); };
    caret.onmousedown = function (e) {
      e.preventDefault();
      if (menu.style.display === 'none') { inp.focus(); openAll(); } else { menu.style.display = 'none'; }
    };
    inp.oninput = function () { justFocused = false; draw(inp.value); if (cb) cb(); };
    inp.onkeydown = function (e) { if (e.key === 'Escape') menu.style.display = 'none'; };
    inp.onblur = function () { setTimeout(function () { menu.style.display = 'none'; }, 150); };
    return {
      el: wrap, input: inp,
      get value() { return inp.value; },
      set value(v) { inp.value = v; },
      onPick: function (fn) { cb = fn; }
    };
  }

  function showPingResult(body, ping) {
    body.innerHTML = '';
    const back = elt('div', 'font-size:11px;font-weight:800;color:' + ACC + ';cursor:pointer;margin-bottom:6px;', '‹ назад к пингам');
    back.onclick = function () { body.innerHTML = ''; renderPings(body); };
    body.appendChild(back);
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:2px;', ping.title));

    let lastHtml = '';
    const isPkk = ping.suggest === 'pkk';
    const isLead = ping.suggest === 'leadcontent';
    let notionDays = null, notionDone = false; // из карточки Notion (для строки-тревоги > 15 дней)

    // --- Ситуация (только для 'pkk') ---
    let subSel = null, curSub = (ping.subs && ping.subs[0]) || null;
    if (ping.subs && ping.subs.length) {
      body.appendChild(elt('div', fieldLabel, 'Ситуация'));
      subSel = elt('select', inputCss);
      ping.subs.forEach(function (s, i) { subSel.appendChild(new Option(s.label, String(i))); });
      body.appendChild(subSel);
    }

    // --- Кластер ('leadcontent' — всегда; 'pkk' — только когда пишем РОПу) ---
    let clusterSel = null;
    const clusterBox = elt('div', '');
    body.appendChild(clusterBox);
    if (ping.suggest === 'leadcontent' || isPkk) {
      const crs = readCourse();
      const byCourse = detectCluster(crs);
      const clLabel = elt('div', fieldLabel, 'Кластер' + (byCourse ? '' : ' — курс не распознан, выбери'));
      clusterBox.appendChild(clLabel);
      clusterSel = elt('select', inputCss);
      clusterSel.appendChild(new Option('— выбери кластер —', ''));
      CLUSTER_NAMES.forEach(function (n) { clusterSel.appendChild(new Option(n, n)); });
      clusterSel.value = byCourse || '';
      clusterBox.appendChild(clusterSel);
      if (crs) clusterBox.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:2px;', 'курс: ' + crs));
      // надёжнее — поле «Кластер» самой сделки в амо; подтянется чуть позже,
      // но только если куратор к этому моменту ещё не выбрал что-то руками.
      const clInitial = byCourse || '';
      const deal = amoDealNum();
      if (deal) {
        clusterFromAmoDeal(deal).then(function (fromDeal) {
          if (fromDeal && fromDeal !== clusterSel.value && clusterSel.value === clInitial) {
            clusterSel.value = fromDeal;
            clLabel.textContent = 'Кластер — из сделки в амо';
            if (clusterSel.onchange) clusterSel.onchange();
          }
        });
      }
      if (isPkk) clusterBox.style.display = 'none';
    }

    // --- МОП сделки (для 'paymanual' и 'pkk') ---
    let mopInput = null, mopNote = null, mopName = '';
    if (ping.suggest === 'paymanual' || isPkk) {
      body.appendChild(elt('div', fieldLabel, isPkk ? 'МОП сделки' : 'МОП сделки (для справки, в пинг не идёт)'));
      mopInput = elt('input', inputCss);
      mopInput.placeholder = 'кто вёл сделку';
      body.appendChild(mopInput);
      mopNote = elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:2px;', '');
      body.appendChild(mopNote);
      const hasAnyLead = amoDealNums().length > 0 || !!amoContactId();
      if (hasAnyLead) {
        mopNote.textContent = 'смотрю сделки клиента в амо…';
        resolveMopForCase().then(function (r) {
          if (r.name) {
            mopInput.value = r.name;
            mopName = r.name;
            const src = r.rank >= 2 ? 'из амо — кто продал сделку' : 'по данным амо — проверь, тот ли это МОП';
            mopNote.textContent = src + (r.dealNum ? ' (сделка ' + r.dealNum + ')' : '');
            // ссылка на сделку = та же сделка, по которой нашёлся МОП (а не первая попавшаяся на странице),
            // если куратор не успел поправить её руками
            if (r.dealNum && ping.linkKind === 'amo' && linkInput && linkInput.value === autoLink('amo')) {
              linkInput.value = 'https://eduson.amocrm.ru/leads/detail/' + r.dealNum;
              if (linkInput.oninput) linkInput.oninput();
            }
            applyMopTag(r.name);
            recompute();
          } else if (r.err === 'NOAUTH') {
            mopNote.textContent = 'амо не пустило. Открой eduson.amocrm.ru в соседней вкладке, войди, вернись и открой пинг заново. Если не помогает — впиши МОП сам.';
          } else if (r.err && r.err !== 'no-deal') {
            mopNote.textContent = 'амо ответило «' + r.err + '» — впиши имя МОП сам.';
          } else {
            mopNote.textContent = 'МОП в амо не нашёлся — впиши имя сам.';
          }
        }).catch(function () {
          mopNote.textContent = 'не получилось прочитать амо — впиши имя МОП сам.';
        });
      } else {
        mopNote.textContent = 'номера сделки в карточке нет — впиши имя сам.';
      }
    }

    // --- Курс (для 'pkk' — некоторым ситуациям; подтягивается из карточки) ---
    let courseBox = null, courseInput = null;
    if (isPkk) {
      courseBox = elt('div', '');
      courseBox.appendChild(elt('div', fieldLabel, 'Курс (для шаблона)'));
      courseInput = elt('input', inputCss);
      courseInput.value = readCourse() || '';
      courseInput.placeholder = 'название курса';
      courseBox.appendChild(courseInput);
      courseBox.style.display = 'none';
      body.appendChild(courseBox);
    }

    // --- Кому (выбор тега) ---
    let tagSel = null, manualInput = null, respSel = null, manualBox = null;
    const manualTag = ping.suggest === 'paymanual' || isPkk;
    const needTag = ping.suggest !== 'none';
    const RESP_NONE = 'Нет ответственного — тег лида контента';
    let respCombo = null;
    if (needTag && isLead) {
      // «Завис вопрос»: одно поле — можно ВПИСАТЬ (список фильтруется) ИЛИ выбрать мышкой.
      // Поле пустое = «нет ответственного» (первый пункт списка). Клик по полю → выпадает список.
      body.appendChild(elt('div', fieldLabel, 'Ответственный по вопросу'));
      const rows = [{ label: RESP_NONE, value: RESP_NONE }]
        .concat(QUESTION_RESPONSIBLES.map(function (p) { return { label: p.name + ' · ' + p.tag, value: p.name + ' — ' + p.tag }; }))
        .concat(CLUSTER_NAMES.filter(function (c) { return CLUSTERS[c].lead; }).map(function (c) {
          const L = CLUSTERS[c].lead;
          return { label: 'Лид ' + c + ' · ' + L.name + ' · ' + L.tag, value: L.name + ' — ' + L.tag };
        }));
      respCombo = combo(rows, 'имя, @тег или «нет ответственного»', '');
      body.appendChild(respCombo.el);
      respSel = respCombo.input;
    }
    if (needTag && !isLead) {
      manualBox = elt('div', '');
      body.appendChild(manualBox);
      manualBox.appendChild(elt('div', fieldLabel, ping.suggest === 'paymanual' ? 'Тег (впиши сам)' : 'Кому'));
      manualInput = elt('input', inputCss);
      manualInput.placeholder = '@тег';
      if (!manualTag) {
        tagSel = elt('select', inputCss);
        manualBox.appendChild(tagSel);
        manualInput.style.cssText = inputCss + 'margin-top:5px;display:none;';
      }
      manualBox.appendChild(manualInput);
    }

    // --- Ссылка (для «Новый лид» ссылки нет — linkKind 'none') ---
    let linkInput = null;
    if (ping.linkKind && ping.linkKind !== 'none') {
      const lm = LINK_META[ping.linkKind] || LINK_META.notion;
      body.appendChild(elt('div', fieldLabel, lm.label));
      linkInput = elt('input', inputCss);
      linkInput.placeholder = lm.ph;
      linkInput.value = autoLink(ping.linkKind);
      body.appendChild(linkInput);
    }

    // --- Notion: одна карточка вопроса (только «Завис вопрос»). Если ссылок 2+ — берём ту,
    //     что внёс(ла) текущий куратор («Кто внес» = created_by), иначе самую свежую. ---
    if (isLead) {
      const cards = findNotionCards();
      const nBox = elt('div', 'font-size:11px;font-weight:700;margin-top:5px;line-height:1.5;color:#9CA3AF;', '');
      body.appendChild(nBox);
      if (!cards.length) {
        nBox.textContent = 'Notion: ссылки на карточку в чате не нашла';
      } else {
        nBox.textContent = 'Notion: читаю карточку…';
        (async function () {
          let chosen;
          if (cards.length === 1) {
            chosen = { card: cards[0], data: await notionCard(cards[0].id) };
          } else {
            const me = await notionMe();
            const all = await Promise.all(cards.map(async function (c) { return { card: c, data: await notionCard(c.id) }; }));
            const ok = all.filter(function (x) { return x.data && !x.data.err; });
            chosen = ok.find(function (x) { return me && x.data.createdBy === me; })
              || ok.slice().sort(function (a, b) { return (b.data.createdTime || 0) - (a.data.createdTime || 0); })[0]
              || all[0];
          }
          nBox.innerHTML = '';
          const r = chosen.data;
          if (linkInput && !linkInput.value) linkInput.value = chosen.card.url;
          if (r.err) { nBox.textContent = 'Notion: ' + r.err; return; }
          if (cards.length > 1) nBox.appendChild(elt('div', 'color:#6B7280;', 'В чате ' + cards.length + ' карточки — показываю ту, что внесла ты:'));

          const untouched = respCombo && !respCombo.value.trim();
          if (r.ownerChecked && r.ownerId) {
            const oname = await notionUserName(r.ownerId);
            const p = ownerToTag(oname);
            nBox.appendChild(elt('div', 'color:#374151;', '👤 Оунер: ' + oname + (p ? ' → ' + p.tag : ' (тег не нашла, впиши сам)')));
            if (p && untouched) { respCombo.value = p.name + ' — ' + p.tag; applyResp(); }
          } else if (r.ownerChecked) {
            nBox.appendChild(elt('div', 'color:#374151;', '👤 Оунер от контента не назначен → нет ответственного'));
            if (untouched) { respCombo.value = RESP_NONE; applyResp(); }
          }
          if (r.status) {
            const s = elt('div', '', (r.done ? '✅ ' : '⏳ ') + 'Статус: ' + r.status);
            s.style.color = r.done ? '#16A34A' : '#B45309';
            nBox.appendChild(s);
          }
          if (r.days != null) {
            const overdue = !r.done && r.days > 15;
            const d = elt('div', '', (overdue ? '🚨 ' : '📅 ') + 'Вопрос в работе: ' + r.days + ' дн.');
            d.style.color = overdue ? '#DC2626' : '#374151';
            nBox.appendChild(d);
          }
          const cname = await notionUserName(r.createdBy);
          if (cname) nBox.appendChild(elt('div', 'color:#9CA3AF;', '✍️ Внесла карточку: ' + cname));
          if (!r.status && !r.ownerChecked) nBox.appendChild(elt('div', '', 'Notion: в карточке нет полей «Статус» / «Оунер»'));
          // передаём в текст пинга
          notionDays = (r.days != null) ? r.days : null;
          notionDone = !!r.done;
          recompute();
        })().catch(function () { nBox.textContent = 'Notion: не получилось прочитать карточку'; });
      }
    }

    // --- Превью ---
    body.appendChild(elt('div', fieldLabel, 'Текст пинга'));
    const ta = elt('textarea', 'width:100%;box-sizing:border-box;min-height:150px;border:1px solid #D1D5DB;border-radius:10px;padding:8px 10px;font:500 12px/1.5 ' + FONT + ';color:#111827;resize:vertical;');
    body.appendChild(ta);

    // Автоподстановка тега МОПа в поле «Тег» (для 'paymanual' и 'pkk'). Не затираем то, что куратор уже вписал.
    let mopTagBase = '';
    function applyMopTag(name) {
      if (!manualTag || !manualInput) return;
      if (curSub && curSub.toRop) { manualInput.value = ropTagFor(); return; } // пишем РОПу: руководитель МОПа, иначе РОП кластера
      const mi = MOP_INDEX.get(name);
      const t = mi ? (mi.tag || mi.rg) : '';
      if (t && !manualInput.value.trim()) manualInput.value = t;
      if (mopNote) {
        if (!mopTagBase) mopTagBase = mopNote.textContent;
        mopNote.textContent = mopTagBase + (
          !mi ? ' · тег в справочнике не нашла — впиши сам'
            : mi.tag ? ' · тег подставлен'
            : ' · личного тега нет — тег РГ ' + mi.rg);
      }
    }

    // Разбор поля «Ответственный по вопросу»: «нет ответственного» / конкретный человек / @тег.
    function respMode() {
      const v = ((respSel && respSel.value) || '').trim();
      if (!v || /^нет ответственного/i.test(v)) return { kind: 'lead' };
      const m = v.match(/@[A-Za-z0-9_]+/);
      if (m) return { kind: 'tag', tag: m[0] };
      const fold = function (x) { return x.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(); };
      const p = QUESTION_RESPONSIBLES.find(function (r) { return fold(r.name) === fold(v); });
      return { kind: 'tag', tag: p ? p.tag : v };
    }
    function chosenTag() {
      if (!needTag) return '';
      if (isLead) {
        const rm = respMode();
        if (rm.kind === 'lead') {
          const c = clusterSel && CLUSTERS[clusterSel.value];
          return c ? ((c.lead && c.lead.tag) || c.product.tag) : '';
        }
        return rm.tag;
      }
      if (tagSel && tagSel.value !== '__manual__') return tagSel.value;
      return manualInput.value.trim();
    }
    function recompute() {
      const noResp = !!(isLead && respMode().kind === 'lead');
      const extra = {};
      if (curSub) {
        extra.baseText = curSub.text;
        extra.course = courseInput ? courseInput.value.trim() : '';
        extra.cluster = clusterSel ? clusterSel.value : '';
        extra.mopName = mopName;
      }
      if (isLead && notionDays != null && !notionDone && notionDays > 15) extra.alertDays = notionDays;
      const r = pingFill(ping, chosenTag(), linkInput ? linkInput.value.trim() : '', mopInput ? mopInput.value.trim() : '', noResp, extra);
      ta.value = r.plain;
      lastHtml = r.html;
    }
    // Тег РОПа для ситуации «писать РОПу»: если МОП сделки известен — его руководитель
    // из справочника команд, иначе РОП кластера.
    function ropTagFor() {
      const mi = mopInput && mopInput.value.trim() ? MOP_INDEX.get(mopInput.value.trim()) : null;
      if (mi && mi.rg) return mi.rg;
      const rop = CLUSTER_ROP[clusterSel && clusterSel.value] || null;
      return rop ? rop.tag : '';
    }
    // Переключение ситуации ПКК: показать/скрыть курс и кластер, обновить тег.
    function applySub() {
      if (!subSel) return;
      curSub = ping.subs[parseInt(subSel.value, 10)] || ping.subs[0];
      if (courseBox) courseBox.style.display = curSub.needsCourse ? 'block' : 'none';
      if (clusterBox && isPkk) clusterBox.style.display = curSub.toRop ? 'block' : 'none';
      if (manualInput) {
        if (curSub.toRop) {
          manualInput.value = ropTagFor();
        } else {
          manualInput.value = '';
          if (mopInput && mopInput.value.trim()) applyMopTag(mopInput.value.trim());
        }
      }
      recompute();
    }
    function fillTagSel() {
      if (!tagSel) return;
      tagSel.innerHTML = '';
      const opts = suggestTags(ping, clusterSel ? clusterSel.value : null);
      if (!opts.length) tagSel.appendChild(new Option(ping.suggest === 'leadcontent' ? '— сначала выбери кластер —' : '—', ''));
      opts.forEach(function (o) { tagSel.appendChild(new Option(o.label + '  ·  ' + o.tag, o.tag)); });
      if (!respSel) tagSel.appendChild(new Option('— вписать тег вручную —', '__manual__'));
      tagSel.value = opts.length ? opts[0].tag : '';
      if (!respSel) manualInput.style.display = 'none';
    }
    // Смена «Ответственного по вопросу»: кластер виден только когда ответственного нет
    // (тогда тег = лид контента по кластеру).
    function applyResp() {
      if (!isLead || !respSel) return;
      if (clusterBox) clusterBox.style.display = respMode().kind === 'lead' ? 'block' : 'none';
      recompute();
    }
    fillTagSel();
    applyResp();
    if (subSel) applySub(); else recompute();

    if (subSel) subSel.onchange = applySub;
    if (courseInput) courseInput.oninput = recompute;
    if (respCombo) respCombo.onPick(applyResp);
    if (clusterSel) clusterSel.onchange = function () {
      fillTagSel();
      if (isPkk && curSub && curSub.toRop && manualInput) manualInput.value = ropTagFor();
      recompute();
    };
    if (tagSel) tagSel.onchange = function () {
      if (!respSel) manualInput.style.display = tagSel.value === '__manual__' ? 'block' : 'none';
      recompute();
    };
    if (manualInput) manualInput.oninput = recompute;
    if (mopInput) mopInput.oninput = function () {
      // куратор поправил МОПа — подставим тег из справочника (если поле тега ещё пустое)
      if (isPkk && curSub && curSub.toRop && manualInput) manualInput.value = ropTagFor();
      else applyMopTag(mopInput.value.trim());
      recompute();
    };
    if (linkInput) linkInput.oninput = recompute;
    ta.oninput = function () { lastHtml = ''; };

    const copyB = elt('div', 'margin-top:9px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12px;padding:9px 0;border-radius:8px;cursor:pointer;', '📋 Копировать');
    copyB.onclick = function () {
      if (lastHtml) copyRich(ta.value, lastHtml); else copyText(ta.value);
      toast('Скопировано — вставь в нужный чат Телеграм');
    };
    body.appendChild(copyB);
  }

  // Вкладка «Теги» — отдельные разделы, внутри «Команд продаж» — подразделы по руководителям.
  function buildTagSections() {
    const prod = [], leads = [];
    CLUSTER_NAMES.forEach(function (name) {
      const c = CLUSTERS[name];
      const kw = (c.kw || []).join(' ');
      prod.push({ name: name + ' — ' + c.product.name, tag: c.product.tag, note: c.note || '', kw: kw });
      if (c.lead) leads.push({ name: name + ' — ' + c.lead.name, tag: c.lead.tag, note: '', kw: kw });
    });
    const teams = Object.keys(TEAMS).map(function (lead) {
      const t = TEAMS[lead];
      return {
        head: { name: lead, note: 'руководитель' + (t.dept ? ' · ' + t.dept : ''), tag: t.tag },
        rows: t.mops.map(function (m) {
          const nm = Array.isArray(m) ? m[0] : m;
          const own = Array.isArray(m) && m[1];
          return { name: nm, tag: own || t.tag, note: own ? '' : 'личного тега нет — тег РГ' };
        })
      };
    });
    return [
      { title: 'Продакты по кластерам', rows: prod },
      { title: 'Лиды контента', rows: leads },
      { title: 'Проверяющие ДЗ', rows: [{ name: DZ_DEFAULT.name, tag: DZ_DEFAULT.tag, note: 'по умолчанию' }]
        .concat(DZ_REVIEWERS.map(function (d) { return { name: d.name, tag: d.tag, note: '' }; })),
        groups: DZ_GD_GROUPS },
      { title: 'Эскалация', rows: ESCALATIONS.map(function (e) { return { name: e.name, tag: e.tag, note: e.note }; }) },
      { title: 'Директора департаментов', rows: DIRECTORS.map(function (d) { return { name: d.name, tag: d.tag, note: d.note }; }) },
      { title: 'Команды продаж (МОП)', teams: teams }
    ];
  }
  function matchRow(row, terms) {
    if (!terms.length) return true;
    const hay = (row.name + ' ' + (row.tag || '') + ' ' + (row.note || '') + ' ' + (row.kw || '') + ' ' + (row.email || '')).toLowerCase().replace(/ё/g, 'е');
    return terms.every(function (t) { return hay.indexOf(t) !== -1; });
  }

  function renderTags(body) {
    const TAG_SECTIONS = buildTagSections();
    const q = elt('input', 'width:100%;padding:8px 11px;border:1px solid #D1D5DB;border-radius:10px;font:600 13px ' + FONT + ';color:#111827;margin-bottom:8px;');
    q.type = 'search';
    q.placeholder = 'Поиск: МОП, кластер, имя, тег…';
    body.appendChild(q);
    const host = elt('div', '');
    body.appendChild(host);

    // Список команд продаж — из Google-таблицы. Подтянем и, если обновился, перерисуем вкладку.
    const teamsNote = elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-bottom:6px;', '');
    function setTeamsNote() {
      teamsNote.textContent = _salesTeamsErr
        ? ('команды продаж: ' + _salesTeamsErr + ' — показываю встроенный список')
        : _salesTeamsSheet ? ('команды продаж — из листа «' + _salesTeamsSheet + '»')
        : (_salesTeamsAt ? '' : 'команды продаж: загружаю из таблицы…');
    }
    setTeamsNote();
    body.insertBefore(teamsNote, host);
    ensureSalesTeams(function (changed) {
      if (changed && hpPanelTab === 'Теги' && document.body.contains(body)) {
        body.innerHTML = ''; renderTags(body); return;
      }
      setTeamsNote();
    });

    function withClickableTags(host, text) {
      // @тег внутри текста — кликабельный (копирует тег). host — куда добавлять части.
      String(text).split(/(@[A-Za-z0-9_]+)/).forEach(function (part) {
        if (/^@[A-Za-z0-9_]+$/.test(part)) {
          const a = elt('span', 'font:500 11px IBM Plex Mono,' + FONT + ';color:' + ACC_DEEP + ';cursor:pointer;text-decoration:underline;', part);
          a.onclick = function (e) { e.stopPropagation(); copyText(part); toast('Скопирован тег ' + part); };
          host.appendChild(a);
        } else if (part) {
          host.appendChild(document.createTextNode(part));
        }
      });
    }
    function tagRow(row, indent) {
      // Две строки: имя (+ примечание) сверху, тег снизу — ничего не сливается и не едет.
      const it = elt('div', 'padding:6px 8px 6px ' + (indent || 8) + 'px;border-radius:8px;cursor:pointer;');
      it.appendChild(elt('div', 'font-size:12.5px;font-weight:700;color:#111827;line-height:1.35;', row.name));
      const meta = elt('div', 'display:flex;flex-wrap:wrap;gap:4px 8px;margin-top:1px;align-items:baseline;');
      if (row.tag) meta.appendChild(elt('span', 'font:500 11.5px IBM Plex Mono,' + FONT + ';color:' + ACC_DEEP + ';', row.tag));
      else meta.appendChild(elt('span', 'font-size:11px;color:#9CA3AF;font-weight:600;', 'тега нет'));
      if (row.email) meta.appendChild(elt('span', 'font:500 11px IBM Plex Mono,' + FONT + ';color:#9CA3AF;', row.email));
      if (row.note) {
        const noteEl = elt('span', 'font-size:11px;color:#9CA3AF;font-weight:600;');
        withClickableTags(noteEl, row.note);
        meta.appendChild(noteEl);
      }
      it.appendChild(meta);
      it.onmouseenter = function () { it.style.background = '#F0F9FF'; };
      it.onmouseleave = function () { it.style.background = 'transparent'; };
      it.onclick = function () {
        if (row.tag) { copyText(row.tag); toast('Скопирован тег ' + row.tag); return; }
        if (row.email) { copyText(row.email); toast('Скопирована почта ' + row.email); return; }
        toast('У ' + row.name + ' нет ни тега, ни почты');
      };
      return it;
    }
    function collapsible(titleText, count, openByDefault) {
      const wrap = elt('div', 'border-bottom:1px solid #EEF2F5;');
      const head = elt('div', 'display:flex;justify-content:space-between;align-items:center;cursor:pointer;padding:8px 4px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#6B7280;');
      const cont = elt('div', 'padding-bottom:6px;' + (openByDefault ? '' : 'display:none;'));
      const caret = elt('span', 'color:#9CA3AF;font-size:10px;', openByDefault ? '▲' : '▼');
      head.appendChild(elt('span', '', titleText + '  (' + count + ')'));
      head.appendChild(caret);
      head.onclick = function () {
        const open = cont.style.display === 'none';
        cont.style.display = open ? 'block' : 'none';
        caret.textContent = open ? '▲' : '▼';
      };
      wrap.appendChild(head); wrap.appendChild(cont);
      wrap._open = function () { cont.style.display = 'block'; caret.textContent = '▲'; };
      wrap._cont = cont;
      return wrap;
    }

    function draw() {
      const terms = q.value.trim().toLowerCase().replace(/ё/g, 'е').split(/\s+/).filter(Boolean);
      const searching = terms.length > 0;
      host.innerHTML = '';
      let anyHit = false;

      TAG_SECTIONS.forEach(function (sec) {
        if (sec.teams) {
          let teamMatches = [];
          sec.teams.forEach(function (t) {
            const hRows = t.rows.filter(function (r) { return matchRow(r, terms); });
            const headHit = matchRow(t.head, terms);
            if (searching && !headHit && !hRows.length) return;
            teamMatches.push({ t: t, rows: searching ? (headHit ? t.rows : hRows) : t.rows });
          });
          if (searching && !teamMatches.length) return;
          const total = teamMatches.reduce(function (a, x) { return a + x.rows.length + 1; }, 0);
          const box = collapsible(sec.title, total, searching);
          teamMatches.forEach(function (tm) {
            const sub = collapsible('  ' + tm.t.head.name.replace(' — руководитель', ''), tm.rows.length, searching);
            sub._cont.appendChild(tagRow(tm.t.head, 10));
            tm.rows.forEach(function (r) { sub._cont.appendChild(tagRow(r, 20)); });
            box._cont.appendChild(sub);
          });
          host.appendChild(box);
          anyHit = true;
        } else if (sec.groups) {
          const rows = (sec.rows || []).filter(function (r) { return matchRow(r, terms); });
          const groups = sec.groups.map(function (g) {
            return { g: g, rows: g.rows.filter(function (r) { return matchRow(r, terms); }) };
          }).filter(function (x) { return !searching || x.rows.length; });
          if (searching && !rows.length && !groups.length) return;
          const total = rows.length + groups.reduce(function (a, x) { return a + x.rows.length; }, 0);
          const box = collapsible(sec.title, total, searching);
          rows.forEach(function (r) { box._cont.appendChild(tagRow(r)); });
          groups.forEach(function (x) {
            const wrap = elt('div', x.g.highlight ? 'margin:8px 6px 4px;background:#FAEEDA;border:1px solid #F0DBA8;border-radius:10px;padding:2px 2px 6px;' : 'margin:6px 0 0;');
            wrap.appendChild(elt('div', 'padding:6px 8px 2px;font-size:10.5px;font-weight:800;letter-spacing:.03em;color:' + (x.g.highlight ? '#854F0B' : '#6B7280') + ';', x.g.title));
            x.rows.forEach(function (r) { wrap.appendChild(tagRow(r, 10)); });
            if (x.g.note) {
              const noteLine = elt('div', 'font-size:10.5px;color:#854F0B;font-weight:600;padding:2px 8px 2px;');
              withClickableTags(noteLine, x.g.note);
              wrap.appendChild(noteLine);
            }
            box._cont.appendChild(wrap);
          });
          host.appendChild(box);
          anyHit = true;
        } else {
          const rows = sec.rows.filter(function (r) { return matchRow(r, terms); });
          if (searching && !rows.length) return;
          const box = collapsible(sec.title, rows.length, searching);
          rows.forEach(function (r) { box._cont.appendChild(tagRow(r)); });
          host.appendChild(box);
          anyHit = true;
        }
      });
      if (!anyHit) host.appendChild(elt('div', 'color:#9CA3AF;font-weight:700;font-size:12px;padding:14px 0;text-align:center;', '😿 Ничего не найдено'));
    }
    q.addEventListener('input', draw);
    draw();
  }

  /* ==================== ВКЛАДКА «ВОПРОСЫ» — поиск по доске Notion ==================== */
  const FAQ_COLLECTION = 'bfbd127e-e247-4986-aa26-8be168843382';
  const FAQ_VIEW = 'daff7453-0dfa-43fd-a93c-4a4ebe64e31e';
  const FAQ_SPACE = '816a0709-d1b1-494e-8060-6340ffac6df1';
  const FAQ_KEYS = { question: 'Vi>N', answer: 'rc:R', lesson: 'F{w>', status: 'VO}v', course: 'AZ?p' };
  // состояние вкладки «Вопросы» — переживает сворачивание/открытие панели
  var _faqState = { q: '', course: '', link: '', only: true, rows: null };
  var _faqCourses = null; // список названий курсов из базы (кэш)
  async function faqLoadCourses() {
    if (_faqCourses) return _faqCourses;
    try {
      const j = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'collection', id: FAQ_COLLECTION, spaceId: FAQ_SPACE }, version: -1 }] });
      const rec = j.recordMap.collection[FAQ_COLLECTION];
      const cv = (rec.value && rec.value.value) ? rec.value.value : rec.value;
      const sc = (cv && cv.schema) || {};
      const opts = (sc[FAQ_KEYS.course] && sc[FAQ_KEYS.course].options) || [];
      _faqCourses = opts.map(function (o) { return o.value; }).filter(Boolean).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
    } catch (e) { _faqCourses = []; }
    return _faqCourses;
  }
  async function notionQuerySingle(q) {
    const j = await notionPost('queryCollection', {
      collection: { id: FAQ_COLLECTION, spaceId: FAQ_SPACE },
      collectionView: { id: FAQ_VIEW, spaceId: FAQ_SPACE },
      loader: { type: 'reducer', reducers: { collection_group_results: { type: 'results', limit: 40 } }, searchQuery: q, userTimeZone: 'Europe/Moscow' }
    });
    const rr = j.result && j.result.reducerResults && j.result.reducerResults.collection_group_results;
    return { ids: (rr && rr.blockIds) || [], blocks: j.recordMap.block || {} };
  }

  function faqFold(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }
  // корень слова для нестрогого совпадения: "установка"/"установке"/"установить" → "установ"
  function faqStem(w) {
    w = faqFold(w).replace(/[^a-zа-я0-9]+/g, '');
    if (w.length <= 4) return w;
    const cut = w.replace(/(иями|ями|ами|ыми|ими|ого|его|ому|ему|ает|ают|ить|ать|еть|ся|ая|яя|ое|ее|ые|ие|ых|их|ым|им|ах|ях|ов|ев|ей|ой|ий|ый|ую|юю|ешь|ишь|ла|ло|ли|на|не|ни|ть|ю|я|у|е|о|ы|и|а|л|й|ь)$/, '');
    if (cut.length >= 4) return cut;
    return w.slice(0, Math.max(4, Math.ceil(w.length * 0.7)));
  }
  function faqRow(id, blocks) {
    let b = blocks[id];
    for (let i = 0; i < 4; i++) { if (b && b.value && b.value.properties) { b = b.value; break; } b = b && b.value; }
    const P = (b && b.properties) || {};
    const t = function (k) {
      const v = P[k];
      if (!v) return '';
      return v.map(function (s) { return s[0]; }).join('').replace(/[​‎‏﻿]/g, '').trim();
    };
    const status = t(FAQ_KEYS.status);
    return {
      id: id,
      question: t(FAQ_KEYS.question),
      answer: t(FAQ_KEYS.answer),
      lesson: t(FAQ_KEYS.lesson),
      status: status,
      course: t(FAQ_KEYS.course),
      edited: (b && b.last_edited_time) || 0,
      done: /отправлять студенту|студент принял/i.test(status)
    };
  }

  function faqPad(n) { return (n < 10 ? '0' : '') + n; }
  // Дата ответа: из текста ответа ("Ответ от 21.04") или дата последнего изменения карточки.
  function faqAnswerDate(r) {
    const m = (r.answer || '').match(/ответ(?:\s+(?:от|дан[ао]?))?\s*[:—-]?\s*(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?/i);
    let ts = 0, d = '';
    if (m) {
      let y = m[3] || '';
      if (y.length === 2) y = '20' + y;
      if (!y) y = String(new Date(r.edited || Date.now()).getFullYear());
      d = faqPad(+m[1]) + '.' + faqPad(+m[2]) + '.' + y;
      ts = Date.parse(y + '-' + faqPad(+m[2]) + '-' + faqPad(+m[1]));
    } else if (r.edited) {
      const dt = new Date(r.edited);
      d = faqPad(dt.getDate()) + '.' + faqPad(dt.getMonth() + 1) + '.' + dt.getFullYear();
      ts = r.edited;
    }
    if (!d) return null;
    return { text: d, stale: ts > 0 && (Date.now() - ts) > 548 * 864e5 }; // ~1,5 года
  }
  function faqCourseLabel(r) {
    if (r.course) return r.course;
    const s = (r.lesson || '').match(/academy-([a-z0-9-]+)\.eduson\.tv/i);
    if (s) return s[1];
    const c = (r.lesson || '').match(/courses?\/(\d{3,7})/i);
    return c ? ('курс ' + c[1]) : '';
  }

  // Иногда методист пишет ответ не в поле «Ответ методиста», а в теле карточки.
  // Достаём текст блоков карточки и берём его как ответ (если поле пустое).
  var _faqBodyCache = {};
  function faqUnwrapBlock(rec) {
    let v = rec;
    for (let i = 0; i < 5; i++) {
      if (v && v.value && (v.value.type || v.value.properties || v.value.content)) return v.value;
      v = v && v.value;
    }
    return null;
  }
  async function faqBodyAnswer(pageId) {
    if (_faqBodyCache[pageId] !== undefined) return _faqBodyCache[pageId];
    let text = '';
    try {
      const j = await notionPost('loadPageChunk', { pageId: pageId, limit: 60, cursor: { stack: [] }, chunkNumber: 0, verticalColumns: false });
      const bm = (j.recordMap && j.recordMap.block) || {};
      const page = faqUnwrapBlock(bm[pageId]);
      const content = (page && page.content) || [];
      let n = 0;
      const parts = content.map(function (cid) {
        const b = faqUnwrapBlock(bm[cid]);
        if (!b) return '';
        const t = (((b.properties && b.properties.title) || []).map(function (s) { return s[0]; }).join('')).replace(/[​‎‏﻿]/g, '').trim();
        if (!t) { n = 0; return ''; }
        if (b.type === 'numbered_list') { n++; return n + '. ' + t; }
        n = 0;
        if (b.type === 'bulleted_list' || b.type === 'to_do') return '• ' + t;
        return t;
      }).filter(Boolean);
      const body = parts.join('\n').trim();
      const head = body.slice(0, 90).toLowerCase();
      const tail = body.slice(-260).toLowerCase();
      const looksAnswer = /здравствуй|добрый день|добрый вечер|доброе утро|коллеги/.test(head)
        || /желаем|хорошего дня|с уважением|обращайтесь|рады помочь|команда|благодарим/.test(tail);
      if (body.length > 20 && looksAnswer) text = body;
    } catch (e) { text = ''; }
    _faqBodyCache[pageId] = text;
    return text;
  }
  async function faqFillBodyAnswers(rows) {
    const need = rows.filter(function (r) { return !r.answer; }).slice(0, 12);
    await Promise.all(need.map(function (r) {
      return faqBodyAnswer(r.id).then(function (t) {
        if (t) { r.answer = t; r.answerFromBody = true; }
      });
    }));
  }

  // Notion ищет searchQuery как ЦЕЛУЮ ФРАЗУ и не понимает русскую морфологию:
  // "autocad установка" не находит ничего, хотя нужная карточка есть ("...инструкцию по установке...").
  // Поэтому: запрашиваем КАЖДОЕ слово отдельно, объединяем карточки, и оставляем те, где
  // каждое слово запроса либо нашлось поиском Notion, либо встречается корнем в тексте карточки.
  var FAQ_TRANSLIT = {
    'автокад': 'autocad', 'автокада': 'autocad', 'автокаде': 'autocad', 'автокадом': 'autocad',
    'автодеск': 'autodesk', 'ревит': 'revit', 'ревите': 'revit', 'архикад': 'archicad',
    'скетчап': 'sketchup', 'блендер': 'blender', 'корел': 'coreldraw',
    'эксель': 'excel', 'экселе': 'excel', 'экселя': 'excel', 'экселем': 'excel',
    'ворд': 'word', 'ворде': 'word', 'поверпоинт': 'powerpoint', 'пауэрпоинт': 'powerpoint',
    'аутлук': 'outlook', 'оутлук': 'outlook', 'визио': 'visio',
    'повербиай': 'power bi', 'пауэрбиай': 'power bi',
    'фотошоп': 'photoshop', 'фотошопе': 'photoshop', 'иллюстратор': 'illustrator',
    'индизайн': 'indesign', 'фигма': 'figma', 'фигме': 'figma', 'тильда': 'tilda', 'тильде': 'tilda',
    'питон': 'python', 'пайтон': 'python', 'джаваскрипт': 'javascript',
    'скл': 'sql', 'эскюэль': 'sql', 'гитхаб': 'github', 'докер': 'docker',
    'табло': 'tableau', 'ноушн': 'notion', 'ноушен': 'notion', 'миро': 'miro',
    'джира': 'jira', 'жира': 'jira', 'зум': 'zoom', 'зуме': 'zoom', 'слак': 'slack',
    'битрикс': 'bitrix', 'амо': 'amocrm', 'амосрм': 'amocrm',
    'чатгпт': 'chatgpt', 'миджорни': 'midjourney'
  };
  // Частые синонимы тем поддержки: слово -> с чем ещё его искать.
  var FAQ_SYN = {
    'доступ': ['доступы', 'доступа', 'открыт'], 'доступы': ['доступ', 'доступа'],
    'оплата': ['платеж', 'оплатил', 'оплате', 'оплату'], 'оплатил': ['оплата', 'платеж'], 'платеж': ['оплата', 'оплатил'],
    'сертификат': ['диплом', 'удостоверение', 'документ'], 'диплом': ['сертификат', 'удостоверение'],
    'удостоверение': ['сертификат', 'диплом'],
    'вебинар': ['эфир', 'трансляция'], 'эфир': ['вебинар', 'трансляция'],
    'дедлайн': ['срок', 'сроки'], 'срок': ['дедлайн', 'сроки'],
    'логин': ['вход', 'войти', 'авторизация', 'зайти'], 'вход': ['логин', 'войти', 'авторизация', 'зайти'],
    'пароль': ['пароля', 'password'],
    'возврат': ['вернуть', 'рефанд'], 'вернуть': ['возврат', 'рефанд'],
    'тренажер': ['тренажера', 'практика'],
    'дз': ['домашнее', 'домашняя', 'задание'], 'домашка': ['дз', 'домашнее', 'задание'],
    'рассрочка': ['рассрочку', 'кредит', 'долями', 'частями'],
    'куратор': ['куратора'], 'методист': ['методиста', 'преподаватель', 'эксперт'],
    'ошибка': ['ошибку', 'ошибки', 'error', 'баг', 'некорректно'],
    'видео': ['ролик', 'запись', 'лекция'], 'лекция': ['видео', 'урок', 'запись']
  };
  // "Мусорные" слова — не несут смысла для поиска, отбрасываем.
  var FAQ_STOP = new Set(('и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по ее мне было вот от меня о из ему теперь чтобы нет ли если или быть был него до вас нибудь опять уж вам ведь там потому этот того это эту эти этих мой моя при кто чем была сам чтоб без чего раз тоже себе под будет ж тогда где есть надо ней для мы тебя их всё нельзя можно почему зачем когда куда какой какая какие какого пожалуйста подскажите подскажете добрый день здравствуйте привет спасибо студент студента студентка вопрос вопросу проблема помогите помочь').split(' '));
  // Проверка "отличается не больше чем на 1 опечатку" (для названий программ).
  function faqNear(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.min(la, lb) < 5 || Math.abs(la - lb) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (la === lb) { i++; j++; } else if (la > lb) { i++; } else { j++; }
    }
    return edits + (la - i) + (lb - j) <= 1;
  }
  function faqVariants(word) {
    const w0 = faqFold(word).replace(/[^a-zа-я0-9]+/g, '');
    if (!w0) return [];
    const out = [w0];
    const push = function (x) { if (x && out.indexOf(x) === -1) out.push(x); };
    let key = FAQ_TRANSLIT[w0] ? w0 : null;
    if (!key) { for (const k in FAQ_TRANSLIT) { if (faqNear(k, w0)) { key = k; break; } } }
    if (key) { push(key); push(FAQ_TRANSLIT[key]); }
    else {
      let best = null;
      for (const k in FAQ_TRANSLIT) { if (FAQ_TRANSLIT[k] === w0 && (!best || k.length < best.length)) best = k; }
      if (best) push(best);
    }
    (FAQ_SYN[w0] || []).forEach(push);
    return out.slice(0, 4);
  }

  // Разбор запроса: номер курса из ссылки/цифр, slug области, номер лекции, обычные слова.
  function faqTarget(raw) {
    const isUrl = /https?:\/\/|eduson\.tv/i.test(raw);
    let courseId = null;
    const mc = raw.match(/courses?\/(\d{3,7})/i);
    if (mc) courseId = mc[1];
    if (!courseId) { const bare = raw.trim().match(/^\s*(\d{3,7})\s*$/); if (bare) courseId = bare[1]; }
    const msl = raw.match(/academy-([a-z0-9-]+)\.eduson\.tv/i);
    const slug = msl ? msl[1].toLowerCase() : '';
    const mlec = raw.match(/lectures?\/(\d{1,6})/i);
    const lecture = mlec ? mlec[1] : '';
    if (!courseId && !slug && !isUrl) return null;
    let rest = raw
      .replace(/https?:\/\/\S+/ig, ' ').replace(/\S*eduson\.tv\S*/ig, ' ')
      .replace(/\d{3,}/g, ' ')
      .toLowerCase().split(/\s+/).map(function (w) { return w.replace(/[^a-zа-яё0-9]+/gi, ''); })
      .filter(function (w) { return w.length >= 2 && !FAQ_STOP.has(faqFold(w)); });
    if (!rest.length && !courseId && slug) {
      rest = slug.split('-').filter(function (s) { return s.length > 2; });
    }
    return { courseId: courseId, slug: slug, lecture: lecture, words: rest.slice(0, 3) };
  }

  // Поиск по ссылке на урок / номеру курса. Карточка засчитывается ТОЛЬКО если совпадение
  // идёт по графе «Номер урока / ссылка» (поле lesson): номер курса, тот же учебный портал
  // academy-<slug> или голый номер курса в этом поле. Упоминание номера в тексте вопроса или
  // ответа «карточкой по этому уроку» не считается — так в выдачу не лезут посторонние карточки.
  async function faqSearchByCourse(tgt) {
    const queries = [];
    const pushQ = function (x) { x = String(x || '').trim(); if (x && queries.indexOf(x) === -1) queries.push(x); };
    if (tgt.courseId) pushQ(tgt.courseId);
    if (tgt.slug) { pushQ(tgt.slug); pushQ(tgt.slug.replace(/-/g, ' ')); }
    tgt.words.forEach(function (w) { faqVariants(w).forEach(pushQ); });
    if (!queries.length) return [];
    const results = await Promise.all(queries.slice(0, 6).map(notionQuerySingle));
    const blocks = {};
    results.forEach(function (r) { Object.assign(blocks, r.blocks); });
    const seen = {}, order = [];
    results.forEach(function (r) { r.ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; order.push(id); } }); });
    const wordStems = tgt.words.map(function (w) { return faqVariants(w).map(faqStem).filter(Boolean); });
    const cidRe = tgt.courseId ? new RegExp('/courses?/' + tgt.courseId + '(?![0-9])') : null;
    const bareCidRe = tgt.courseId ? new RegExp('(^|[^0-9])' + tgt.courseId + '([^0-9]|$)') : null;
    const slugRe = tgt.slug ? new RegExp('academy-' + tgt.slug.replace(/[-.]/g, '\\$&') + '\\.eduson\\.tv', 'i') : null;
    const lecRe = tgt.lecture ? new RegExp('lectures?/' + tgt.lecture + '(?![0-9])') : null;
    const strict = !!(cidRe || slugRe); // задан курс/урок — чужие карточки не подмешиваем

    const scored = order.map(function (id) {
      const row = faqRow(id, blocks);
      const lesson = row.lesson || '';
      const L = faqFold(lesson), Q = faqFold(row.question), A = faqFold(row.answer);
      let lessonMatch = false, score = 0;
      if (cidRe) {
        if (cidRe.test(lesson)) {
          lessonMatch = true;
          const firstCourse = (lesson.match(/courses?\/(\d{3,7})/i) || [])[1];
          score += (firstCourse === tgt.courseId) ? 100 : 45;   // основной курс карточки / просто упомянут
        } else if (bareCidRe.test(L)) {
          lessonMatch = true; score += 30;                       // номер курса в поле «Урок» без /courses/
        }
      } else if (slugRe && slugRe.test(lesson)) {
        lessonMatch = true; score += 60;                         // тот же учебный портал (номер курса не задан)
      }
      if (lecRe && lecRe.test(lesson)) score += 20;              // совпал и номер лекции
      wordStems.forEach(function (stems) {
        if (stems.some(function (s) { return Q.indexOf(s) !== -1; })) score += 5;
        else if (stems.some(function (s) { return L.indexOf(s) !== -1 || A.indexOf(s) !== -1; })) score += 2;
      });
      if (row.answer) score += 1;
      if (row.done) score += 1;
      return { row: row, score: score, lessonMatch: lessonMatch };
    });

    let use = scored.filter(function (s) { return s.lessonMatch; });
    // Ни курса, ни slug в запросе (искали только словами из ссылки) и по графе «Урок» пусто —
    // тогда покажем найденное по словам. При поиске по курсу/уроку — только строгие совпадения.
    if (!use.length && !strict) use = scored.filter(function (s) { return s.score > 0; });
    use.sort(function (a, b) { return b.score - a.score; });
    return use.slice(0, 15).map(function (s) { return s.row; });
  }

  // Notion ищет searchQuery как ЦЕЛУЮ ФРАЗУ, не знает морфологии и не знает, что
  // "автокад" == "autocad". Для каждого слова берём варианты (рус/лат, синонимы, опечатка),
  // запрашиваем каждый, объединяем карточки; карточка проходит, если КАЖДОЕ слово нашлось
  // поиском Notion или встречается корнем в тексте. Сортируем по релевантности.
  async function notionQuestionSearch(term) {
    const raw = String(term || '').trim();
    const tgt = faqTarget(raw);
    if (tgt && (tgt.courseId || tgt.slug || tgt.words.length)) return await faqSearchByCourse(tgt);

    let rawWords = raw.toLowerCase().split(/\s+/).map(function (w) { return w.replace(/[^a-zа-яё0-9]+/gi, ''); }).filter(Boolean);
    const meaningful = rawWords.filter(function (w) { return w.length >= 2 && !FAQ_STOP.has(faqFold(w)); });
    if (meaningful.length) rawWords = meaningful;
    const isLink = false;
    const words = rawWords.filter(function (w) { return w.length >= 2; }).slice(0, 3);
    if (!words.length) return [];

    const wordVariants = words.map(faqVariants).filter(function (v) { return v.length; });
    if (!wordVariants.length) return [];
    const terms = [];
    wordVariants.forEach(function (vs) { vs.forEach(function (v) { if (terms.indexOf(v) === -1) terms.push(v); }); });
    const use1 = terms.slice(0, 7);
    const results = await Promise.all(use1.map(notionQuerySingle));
    const blocks = {};
    results.forEach(function (r) { Object.assign(blocks, r.blocks); });
    const termSet = {};
    use1.forEach(function (t, i) { termSet[t] = new Set(results[i].ids); });
    const seen = {}, order = [];
    results.forEach(function (r) { r.ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; order.push(id); } }); });

    const variantStems = wordVariants.map(function (vs) { return vs.map(faqStem).filter(Boolean); });
    const N = wordVariants.length;
    const scored = order.map(function (id) {
      const row = faqRow(id, blocks);
      const inQ = faqFold(row.question), inA = faqFold(row.answer), inL = faqFold(row.lesson);
      // qHits — слово в САМОМ вопросе студента (это и есть «по теме»);
      // textHits — слово хоть где-то в тексте карточки (вопрос/ответ/урок).
      let qHits = 0, textHits = 0, score = 0;
      wordVariants.forEach(function (vs, wi) {
        const stems = variantStems[wi];
        const q = stems.some(function (s) { return inQ.indexOf(s) !== -1; });
        const a = stems.some(function (s) { return inA.indexOf(s) !== -1; });
        const l = stems.some(function (s) { return inL.indexOf(s) !== -1; });
        const inSet = vs.some(function (v) { return termSet[v] && termSet[v].has(id); });
        if (q) qHits++;
        if (q || a || l) textHits++;
        if (q) score += 5; else if (l) score += 3; else if (a) score += 2; else if (inSet) score += 0.5;
      });
      if (row.answer) score += 1;
      if (row.done) score += 1;
      return { row: row, qHits: qHits, textHits: textHits, score: score };
    });

    let use;
    if (isLink || N < 2) {
      // ссылка на урок / одно слово — показываем всё найденное, лучшее сверху
      use = scored.filter(function (s) { return s.textHits >= 1; });
    } else {
      // несколько слов: каждое должно реально встречаться в карточке,
      // и хотя бы одно — прямо в вопросе студента. Иначе это «мимо».
      use = scored.filter(function (s) { return s.textHits >= N && s.qHits >= 1; });
      if (use.length < 2) use = scored.filter(function (s) { return s.textHits >= N - 1 && s.qHits >= 1; });
      if (use.length < 2) use = scored.filter(function (s) { return s.qHits >= 1 && s.textHits >= 1; });
    }
    use.sort(function (a, b) { return (b.qHits - a.qHits) || (b.score - a.score); });
    return use.slice(0, 12).map(function (s) { return s.row; });
  }

  function faqSameCourse(a, b) {
    a = faqFold(a); b = faqFold(b);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1;
  }
  // Все вопросы выбранного курса (когда задан только курс) — свежие ответы сверху.
  async function faqByCourse(name) {
    const w = name.split(/\s+/).filter(function (x) { return x.length >= 3; }).sort(function (a, b) { return b.length - a.length; })[0] || name;
    const r = await notionQuerySingle(w);
    let rows = (r.ids || []).map(function (id) { return faqRow(id, r.blocks); });
    rows = rows.filter(function (x) { return faqSameCourse(x.course, name); });
    rows.sort(function (a, b) { return (b.edited || 0) - (a.edited || 0); });
    return rows.slice(0, 20);
  }

  /* ==================== ВКЛАДКА «НОУШЕН» — 3 под-вкладки: Поиск | Создать карточку | Ревью резюме ==================== */
  // Состояние под-вкладки «создать» — переживает сворачивание панели (только мутируем, не пересоздаём).
  var _qcState = { sub: '', theme: '', course: null, link: '', mail: null, q: '', files: [], lastUrl: '' };
  // Состояние под-вкладки «Ревью резюме» — та же логика (мутируем, не пересоздаём).
  var _qrState = { name: null, course: null, mail: null, files: [], lastUrl: '' };
  var _faqSchemaCache = null;

  function nUid() {
    try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function p2(n) { return String(n).padStart(2, '0'); }

  // POST в Notion, который считает УСПЕХОМ любой 2xx (в т.ч. пустое тело — так отвечают транзакции).
  function notionWrite(path, bodyObj) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'POST', url: 'https://app.notion.com/api/v3/' + path, timeout: 25000,
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        data: JSON.stringify(bodyObj),
        onload: function (r) {
          if (r.status >= 200 && r.status < 300) { let j = {}; try { j = JSON.parse(r.responseText || '{}'); } catch (e) {} resolve(j); }
          else if (r.status === 401 || r.status === 403) reject(new Error('NOAUTH'));
          else {
            // Notion кладёт причину отказа в debugMessage/ message — показываем её, а не
            // только обрезанное начало JSON (иначе в ошибке видно лишь «ValidationError»).
            let detail = '';
            try {
              const err = JSON.parse(r.responseText || '{}');
              detail = err.debugMessage || err.message || '';
            } catch (e) {}
            if (!detail) detail = String(r.responseText || '').slice(0, 400);
            reject(new Error('http-' + r.status + (detail ? ' — ' + detail : '')));
          }
        },
        onerror: function () { reject(new Error('сеть')); },
        ontimeout: function () { reject(new Error('таймаут')); }
      });
    });
  }
  // Notion (с 09.2026) не принимает прямой 'set' в properties у существующей карточки:
  // «Block property value updates must use high-level property operations». Формат — как у самого сайта.
  function notionSetPropOps(spaceId, blockId, propId, value) {
    const ptr = { table: 'block', id: blockId, spaceId: spaceId };
    return [
      { command: 'updateBlockPropertyValue', pointer: ptr, path: ['properties', propId],
        args: { primitiveOp: { command: 'set', args: value } },
        onlyLogVersionMismatch: true, blockPropertyValueExpectedVersions: {}, additionalUpdatedPointers: [ptr] },
      { pointer: ptr, path: [], command: 'update', args: { last_edited_time: Date.now() } }
    ];
  }
  // Пробуем современный эндпоинт транзакций, затем запасной.
  async function notionTx(operations) {
    const body = { requestId: nUid(), transactions: [{ id: nUid(), spaceId: FAQ_SPACE, operations: operations }] };
    try { return await notionWrite('saveTransactionsFanout', body); }
    catch (e1) {
      if (e1.message === 'NOAUTH') throw e1;
      try { return await notionWrite('saveTransactions', body); }
      catch (e2) {
        if (e2.message === 'NOAUTH') throw e2;
        console.warn('[eduson-helper] обе транзакции не прошли:', e1.message, '||', e2.message);
        throw e2;
      }
    }
  }

  // Полная схема доски (свойства: id → {name, type, options}). Кэш.
  async function faqSchema() {
    if (_faqSchemaCache) return _faqSchemaCache;
    const j = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'collection', id: FAQ_COLLECTION, spaceId: FAQ_SPACE }, version: -1 }] });
    const rec = j.recordMap.collection[FAQ_COLLECTION];
    const cv = (rec && rec.value && rec.value.value) ? rec.value.value : (rec && rec.value) || {};
    _faqSchemaCache = { raw: cv.schema || {}, parent_id: cv.parent_id || '' };
    return _faqSchemaCache;
  }
  // Найти свойство по имени (без учёта регистра/пробелов; поддержка нескольких вариантов имени).
  function faqProp(schema, names) {
    const want = (Array.isArray(names) ? names : [names]).map(function (s) { return s.toLowerCase().replace(/\s+/g, ' ').trim(); });
    const keys = Object.keys(schema.raw);
    for (const k of keys) {
      const nm = String(schema.raw[k].name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (want.indexOf(nm) !== -1) return { id: k, type: schema.raw[k].type, name: schema.raw[k].name };
    }
    // мягко: содержит
    for (const k of keys) {
      const nm = String(schema.raw[k].name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (want.some(function (w) { return nm.indexOf(w) !== -1; })) return { id: k, type: schema.raw[k].type, name: schema.raw[k].name };
    }
    return null;
  }

  // Создать карточку-вопрос на доске. d = {title, email, course, lesson, question}. → {id, url}
  async function notionCreateQuestion(d) {
    const me = await notionMe();
    const schema = await faqSchema();
    const seg = function (txt) { return [[String(txt == null ? '' : txt)]]; };
    const props = { title: seg(d.title) };
    const pMail = faqProp(schema, ['почта студента', 'почта клиента', 'email']);
    const pCourse = faqProp(schema, ['курс', 'программа']);
    const pLesson = faqProp(schema, ['номер урока / ссылка', 'номер урока/ссылка', 'ссылка на урок', 'номер урока']);
    const pQ = faqProp(schema, ['вопрос студента', 'вопрос']);
    const pDate = faqProp(schema, ['когда внес', 'когда внёс']);
    const pWho = faqProp(schema, ['кто внес', 'кто внёс']);
    if (pMail && d.email) props[pMail.id] = seg(d.email);
    if (pCourse && d.course) props[pCourse.id] = seg(d.course);
    if (pLesson && d.lesson) props[pLesson.id] = seg(d.lesson);
    if (pQ && d.question) props[pQ.id] = seg(d.question);
    if (pDate && pDate.type === 'date') {
      const dd = new Date();
      props[pDate.id] = [['‣', [['d', { type: 'date', start_date: dd.getFullYear() + '-' + p2(dd.getMonth() + 1) + '-' + p2(dd.getDate()) }]]]];
    }
    if (pWho && pWho.type === 'person' && me) props[pWho.id] = [['‣', [['u', me]]]];

    const NEW = nUid();
    const now = Date.now();
    const ptr = { table: 'block', id: NEW, spaceId: FAQ_SPACE };
    const ops = [{
      pointer: ptr, path: [], command: 'set', args: {
        type: 'page', id: NEW, version: 1, alive: true,
        parent_id: FAQ_COLLECTION, parent_table: 'collection', space_id: FAQ_SPACE,
        properties: props,
        // Автора и редактора Notion берёт из активной сессии сам (created_by_id не передаём:
        // если notionMe() вернул не того пользователя, Notion отклоняет всю транзакцию).
        created_time: now, last_edited_time: now
      }
    }];
    const resp = await notionTx(ops);
    console.log('[eduson-helper] карточка Notion создана:', NEW, resp);
    return { id: NEW, url: 'https://www.notion.so/' + NEW.replace(/-/g, '') };
  }

  // Загрузить файл в хранилище Notion (для конкретной карточки). → {name, url}
  async function notionUploadFile(cardId, file) {
    const info = await notionPost('getUploadFileUrl', {
      bucket: 'secure',
      name: file.name || ('file-' + Date.now()),
      contentType: file.type || 'application/octet-stream',
      record: { table: 'block', id: cardId, spaceId: FAQ_SPACE }
    });
    const putUrl = info.signedPutUrl || info.signedUploadUrl;
    const finalUrl = info.url;
    if (!putUrl || !finalUrl) throw new Error('Notion не дал ссылку для загрузки');
    await new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'PUT', url: putUrl, data: file, timeout: 90000,
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        onload: function (r) { (r.status >= 200 && r.status < 300) ? resolve() : reject(new Error('хранилище ответило ' + r.status)); },
        onerror: function () { reject(new Error('сеть при загрузке файла')); },
        ontimeout: function () { reject(new Error('файл грузился слишком долго')); }
      });
    });
    return { name: file.name || 'файл', url: finalUrl };
  }
  // Прикрепить загруженные файлы к свойству «Файлы студента».
  async function notionAttachFiles(cardId, infos) {
    const schema = await faqSchema();
    const pf = faqProp(schema, ['файлы студента', 'файлы студент', 'файлы']);
    if (!pf) throw new Error('поле «Файлы студента» не нашлось');
    const val = [];
    infos.forEach(function (f, i) { if (i) val.push([',']); val.push([f.name, [['a', f.url]]]); });
    await notionTx(notionSetPropOps(FAQ_SPACE, cardId, pf.id, val));
  }

  /* ---------- Notion: доска «Ревью резюме студентов» (отдельная от «Вопросы студентов») ----------
     Страница https://app.notion.com/p/eduson/19b9fc87e8ac484a9d1fc8ebc3d6d731 . Поля доски:
     Name(title) / Почта студента(text) / Точное название курса(text) / Файл резюме студента(file) /
     Когда добавлено на доску(date, авто) / Кто добавил(person, авто) / Status(status: To-do →
     «Not started» / In progress / Complete — новая карточка всегда в «Not started» = столбец To-do).
     «Дедлайн проверки» (formula) и «Кто проверяет» — заполняет HR, мы не трогаем. */
  const RESUME_COLLECTION = '138bed08-ea0d-4a1c-adbb-f1523be43a2e';
  const RESUME_SPACE = '816a0709-d1b1-494e-8060-6340ffac6df1';
  var _resumeSchemaCache = null;
  async function resumeSchema() {
    if (_resumeSchemaCache) return _resumeSchemaCache;
    const j = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'collection', id: RESUME_COLLECTION, spaceId: RESUME_SPACE }, version: -1 }] });
    const rec = j.recordMap.collection[RESUME_COLLECTION];
    const cv = (rec && rec.value && rec.value.value) ? rec.value.value : (rec && rec.value) || {};
    _resumeSchemaCache = { raw: cv.schema || {}, parent_id: cv.parent_id || '' };
    return _resumeSchemaCache;
  }
  async function notionTxResume(operations) {
    const body = { requestId: nUid(), transactions: [{ id: nUid(), spaceId: RESUME_SPACE, operations: operations }] };
    try { return await notionWrite('saveTransactionsFanout', body); }
    catch (e1) {
      if (e1.message === 'NOAUTH') throw e1;
      try { return await notionWrite('saveTransactions', body); }
      catch (e2) {
        if (e2.message === 'NOAUTH') throw e2;
        console.warn('[eduson-helper] обе транзакции (резюме) не прошли:', e1.message, '||', e2.message);
        throw e2;
      }
    }
  }
  // Создать карточку на доске «Ревью резюме студентов». d = {name, email, course}. → {id, url}
  async function notionCreateResumeCard(d) {
    const me = await notionMe();
    const schema = await resumeSchema();
    const seg = function (txt) { return [[String(txt == null ? '' : txt)]]; };
    const props = { title: seg(d.name) };
    const pMail = faqProp(schema, ['почта студента', 'почта клиента', 'email']);
    const pCourse = faqProp(schema, ['точное название курса', 'название курса', 'курс']);
    const pDate = faqProp(schema, ['когда добавлено на доску', 'когда добавлено', 'когда добавлен']);
    const pWho = faqProp(schema, ['кто добавил']);
    const pStatus = faqProp(schema, ['status', 'статус']);
    if (pMail && d.email) props[pMail.id] = seg(d.email);
    if (pCourse && d.course) props[pCourse.id] = seg(d.course);
    if (pDate && pDate.type === 'date') {
      const dd = new Date();
      props[pDate.id] = [['‣', [['d', { type: 'date', start_date: dd.getFullYear() + '-' + p2(dd.getMonth() + 1) + '-' + p2(dd.getDate()) }]]]];
    }
    if (pWho && pWho.type === 'person' && me) props[pWho.id] = [['‣', [['u', me]]]];
    // значение статуса — как у обычного select: текст = имя опции («Not started» лежит в группе To-do).
    if (pStatus && pStatus.type === 'status') props[pStatus.id] = seg('Not started');

    const NEW = nUid();
    const now = Date.now();
    const ptr = { table: 'block', id: NEW, spaceId: RESUME_SPACE };
    const ops = [{
      pointer: ptr, path: [], command: 'set', args: {
        type: 'page', id: NEW, version: 1, alive: true,
        parent_id: RESUME_COLLECTION, parent_table: 'collection', space_id: RESUME_SPACE,
        properties: props,
        // created_by_id/last_edited_by_id не передаём — Notion ставит их из активной сессии.
        created_time: now, last_edited_time: now
      }
    }];
    const resp = await notionTxResume(ops);
    console.log('[eduson-helper] карточка «Ревью резюме» создана:', NEW, resp);
    return { id: NEW, url: 'https://www.notion.so/' + NEW.replace(/-/g, '') };
  }
  async function notionUploadResumeFile(cardId, file) {
    const info = await notionPost('getUploadFileUrl', {
      bucket: 'secure',
      name: file.name || ('file-' + Date.now()),
      contentType: file.type || 'application/octet-stream',
      record: { table: 'block', id: cardId, spaceId: RESUME_SPACE }
    });
    const putUrl = info.signedPutUrl || info.signedUploadUrl;
    const finalUrl = info.url;
    if (!putUrl || !finalUrl) throw new Error('Notion не дал ссылку для загрузки');
    await new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'PUT', url: putUrl, data: file, timeout: 90000,
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        onload: function (r) { (r.status >= 200 && r.status < 300) ? resolve() : reject(new Error('хранилище ответило ' + r.status)); },
        onerror: function () { reject(new Error('сеть при загрузке файла')); },
        ontimeout: function () { reject(new Error('файл грузился слишком долго')); }
      });
    });
    return { name: file.name || 'файл', url: finalUrl };
  }
  // Прикрепить загруженное резюме к свойству «Файл резюме студента».
  async function notionAttachResumeFile(cardId, infos) {
    const schema = await resumeSchema();
    const pf = faqProp(schema, ['файл резюме студента', 'файл резюме', 'резюме']);
    if (!pf) throw new Error('поле «Файл резюме студента» не нашлось');
    const val = [];
    infos.forEach(function (f, i) { if (i) val.push([',']); val.push([f.name, [['a', f.url]]]); });
    await notionTxResume(notionSetPropOps(RESUME_SPACE, cardId, pf.id, val));
  }

  function renderQuestions(body) {
    const barCss = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;';
    const tCss = 'display:flex;align-items:center;justify-content:center;text-align:center;cursor:pointer;font-weight:800;font-size:11.5px;padding:8px 4px;border-radius:8px;border:1.5px solid ' + ACC_BD + ';color:' + ACC + ';';
    const bar = elt('div', barCss);
    const inner = elt('div', '');
    const defs = [['Поиск', renderQSearch, 'search'], ['Вопрос на доску', renderQCreate, 'create'], ['Ревью резюме', renderQResume, 'resume'], ['Консультация', renderQConsult, 'consult']];
    const btns = defs.map(function (d) {
      const b = elt('div', tCss, d[0]);
      b.onclick = function () {
        btns.forEach(function (x) { x.style.background = '#fff'; x.style.color = ACC; });
        b.style.background = ACC; b.style.color = '#fff';
        _qcState.sub = d[2];
        inner.innerHTML = '';
        d[1](inner);
      };
      return b;
    });
    btns.forEach(function (b) { bar.appendChild(b); });
    body.appendChild(bar);
    body.appendChild(inner);
    (_qcState.sub === 'create' ? btns[1] : _qcState.sub === 'resume' ? btns[2] : _qcState.sub === 'consult' ? btns[3] : btns[0]).onclick();
  }

  function renderQSearch(body) {
    const ANYC = '— любой курс —';
    const mkLabel = function (t) { return elt('div', 'font-size:10px;font-weight:800;color:#6B7280;margin:6px 0 2px;', t); };
    const inCss = 'width:100%;padding:7px 10px;border:1px solid #D1D5DB;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;';

    body.appendChild(mkLabel('Текстовое поле'));
    const q = elt('input', inCss);
    q.type = 'search';
    q.placeholder = 'слово, кусок вопроса…';
    q.value = _faqState.q || '';
    body.appendChild(q);

    body.appendChild(mkLabel('Выберите курс'));
    const courseRows = [{ label: ANYC, value: '' }];
    const courseCombo = combo(courseRows, 'начните вводить название курса…', _faqState.course || '');
    body.appendChild(courseCombo.el);
    faqLoadCourses().then(function (list) {
      list.forEach(function (c) { courseRows.push({ label: c, value: c }); });
    });

    body.appendChild(mkLabel('Ссылка на урок'));
    const linkInp = elt('input', inCss);
    linkInp.type = 'search';
    linkInp.placeholder = 'вставьте ссылку на урок';
    linkInp.value = _faqState.link || '';
    body.appendChild(linkInp);

    const opts = elt('label', 'display:flex;align-items:center;gap:5px;font-size:10.5px;color:#6B7280;font-weight:600;margin:7px 0 4px;cursor:pointer;');
    const only = elt('input', ''); only.type = 'checkbox'; only.checked = _faqState.only !== false;
    opts.appendChild(only); opts.appendChild(document.createTextNode('только с ответом методиста'));
    body.appendChild(opts);
    body.appendChild(elt('div', 'font-size:10px;color:#9CA3AF;font-weight:600;margin-bottom:6px;', 'Ищет по доске «Вопросы студентов [актуальная доска]» в Notion'));

    const host = elt('div', '');
    body.appendChild(host);

    let seq = 0, timer = null, lastRows = (_faqState.rows && _faqState.rows.slice()) || [];

    function saveState() {
      _faqState.q = q.value.trim();
      _faqState.course = courseCombo.value.trim();
      _faqState.link = linkInp.value.trim();
      _faqState.only = only.checked;
      _faqState.rows = lastRows;
    }

    function paint() {
      let rows = lastRows.slice();
      if (only.checked) rows = rows.filter(function (r) { return r.answer; });
      host.innerHTML = '';
      if (!rows.length) { host.appendChild(elt('div', 'color:#9CA3AF;font-weight:700;font-size:12px;padding:12px 0;text-align:center;', lastRows.length ? '😿 С ответом ничего нет — сними галочку' : '😿 Ничего не нашлось')); return; }
      rows.forEach(function (r) {
        const card = elt('div', 'border:1px solid #E5E7EB;border-radius:11px;padding:9px 11px;margin-bottom:7px;');

        // Вопрос студента — свёрнут (он длинный). Клик по строке раскрывает полный текст.
        const qLine = (r.question || '(без текста вопроса)').replace(/\s+/g, ' ').trim();
        const head = elt('div', 'display:flex;gap:6px;align-items:flex-start;cursor:pointer;');
        const chev = elt('span', 'font-size:10px;color:#9CA3AF;line-height:1.5;flex:0 0 auto;user-select:none;', '▸');
        const qPrev = elt('div', 'flex:1 1 auto;font-weight:600;font-size:10.5px;color:#6B7280;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', 'Вопрос: ' + qLine);
        head.appendChild(chev); head.appendChild(qPrev);
        card.appendChild(head);
        const qFull = elt('div', 'display:none;font-size:11px;color:#374151;font-weight:500;line-height:1.4;white-space:pre-wrap;background:#F3F4F6;border-radius:8px;padding:7px 9px;margin-top:5px;', r.question || '(без текста вопроса)');
        card.appendChild(qFull);
        let qOpen = false;
        head.onclick = function () {
          qOpen = !qOpen;
          qFull.style.display = qOpen ? 'block' : 'none';
          qPrev.style.whiteSpace = qOpen ? 'normal' : 'nowrap';
          qPrev.textContent = qOpen ? 'Вопрос студента:' : ('Вопрос: ' + qLine);
          chev.textContent = qOpen ? '▾' : '▸';
        };

        const meta = elt('div', 'display:flex;flex-wrap:wrap;gap:4px 8px;margin-top:5px;align-items:center;');
        const st = elt('span', 'font-size:10px;font-weight:700;padding:1px 7px;border-radius:999px;color:#374151;', r.status || '—');
        st.style.background = r.done ? '#DCFCE7' : '#FEF3C7';
        meta.appendChild(st);
        const ad = r.answer ? faqAnswerDate(r) : null;
        if (ad) {
          const db = elt('span', 'font-size:10px;font-weight:700;padding:1px 7px;border-radius:999px;', '📅 ' + ad.text + (ad.stale ? ' · давний' : ''));
          db.style.background = ad.stale ? '#FEE2E2' : '#EEF2FF';
          db.style.color = ad.stale ? '#B91C1C' : '#4338CA';
          if (ad.stale) db.title = 'ответ давно не обновлялся — стоит проверить актуальность';
          meta.appendChild(db);
        }
        if (r.course) meta.appendChild(elt('span', 'font-size:10px;color:#6B7280;font-weight:700;', r.course));
        if (r.lesson) meta.appendChild(elt('span', 'font-size:10px;color:#6B7280;font-weight:600;word-break:break-all;', '📚 ' + (r.lesson.length > 70 ? r.lesson.slice(0, 70) + '…' : r.lesson)));
        card.appendChild(meta);

        // Ответ методиста — всегда виден.
        if (r.answer) {
          if (r.answerFromBody) card.appendChild(elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;margin-top:6px;', 'ответ из тела карточки'));
          card.appendChild(elt('div', 'font-size:11px;color:#1F2937;font-weight:500;line-height:1.45;white-space:pre-wrap;background:#F9FAFB;border-radius:8px;padding:7px 9px;margin-top:6px;', r.answer));
          const cp = elt('div', 'margin-top:6px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:11px;padding:6px 0;border-radius:8px;cursor:pointer;', '📋 Копировать ответ');
          cp.onclick = function () { copyText(r.answer); toast('Ответ методиста скопирован'); };
          card.appendChild(cp);
        } else {
          card.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:6px;', 'Ответа методиста пока нет'));
        }
        const open = elt('a', 'display:inline-block;margin-top:5px;font-size:10.5px;font-weight:700;color:' + ACC + ';text-decoration:none;', 'открыть карточку в Notion →');
        open.href = 'https://www.notion.so/' + r.id.replace(/-/g, '');
        open.target = '_blank'; open.rel = 'noopener';
        card.appendChild(open);

        host.appendChild(card);
      });
    }
    only.onchange = function () { saveState(); paint(); };

    async function run() {
      const my = ++seq;
      const text = q.value.trim();
      const link = linkInp.value.trim();
      let course = courseCombo.value.trim();
      if (course === ANYC) course = '';
      saveState();
      if (!link && !course && text.length < 3) { lastRows = []; _faqState.rows = []; host.innerHTML = ''; return; }
      host.innerHTML = '';
      host.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;padding:8px 0;', 'ищу в Notion…'));
      let rows;
      try {
        if (link) rows = await notionQuestionSearch(link);
        else if (text) rows = await notionQuestionSearch(text);
        else rows = await faqByCourse(course);
      } catch (e) {
        if (my !== seq) return;
        host.innerHTML = '';
        host.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;', e.message === 'NOAUTH'
          ? 'Не вижу вход в Notion — открой app.notion.com в соседней вкладке и вернись'
          : 'Notion не ответил, попробуй ещё раз'));
        return;
      }
      if (my !== seq) return;
      if (course && (link || text)) rows = rows.filter(function (r) { return faqSameCourse(r.course, course); });
      lastRows = rows; saveState();
      paint();
      try { await faqFillBodyAnswers(rows); } catch (e) {}
      if (my !== seq) return;
      lastRows = rows; saveState();
      paint();
    }

    q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 450); });
    linkInp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 500); });
    courseCombo.onPick(function () { clearTimeout(timer); run(); });

    if (lastRows.length) paint();
    else if (_faqState.q || _faqState.link || _faqState.course) run();
  }

  /* ---------- под-вкладка «Создать карточку» ---------- */
  function renderQCreate(body) {
    const lab = function (n, t) {
      const d = elt('div', 'display:flex;align-items:baseline;gap:6px;margin:12px 0 4px;');
      d.appendChild(elt('span', 'flex:0 0 auto;width:16px;height:16px;border-radius:50%;background:' + ACC + ';color:#fff;font-size:9px;font-weight:900;display:flex;align-items:center;justify-content:center;', String(n)));
      d.appendChild(elt('span', 'font-size:12px;font-weight:800;color:#1F2937;', t));
      return d;
    };
    const inCss = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #CBD5E1;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;background:#fff;';
    const note = 'font-size:10px;color:#94A3B8;font-weight:600;margin-top:3px;';
    const dd0 = new Date();
    const dateStr = p2(dd0.getDate()) + '.' + p2(dd0.getMonth() + 1) + '.' + dd0.getFullYear();

    // ── состояние: только МУТИРУЕМ _qcState (не пересоздаём) → переживает сворачивание ──
    if (!Array.isArray(_qcState.files)) _qcState.files = [];
    if (_qcState.mail == null) _qcState.mail = readUser().email || '';
    if (_qcState.course == null) _qcState.course = readCourse() || '';
    function save() {
      _qcState.mail = mailInp.value;
      _qcState.theme = themeInp.value;
      _qcState.course = courseCombo.value;
      _qcState.link = linkInp.value;
      _qcState.q = qArea.value;
    }

    body.appendChild(elt('div', 'font-size:10.5px;color:#64748B;font-weight:700;line-height:1.4;', 'Новая карточка на доске «Вопросы студентов»'));

    // 1 · ПОЧТА
    body.appendChild(lab(1, 'Почта студента'));
    const mailInp = elt('input', inCss); mailInp.placeholder = 'client@mail.ru';
    mailInp.value = _qcState.mail || ''; body.appendChild(mailInp);
    body.appendChild(elt('div', note, 'подставлена из карточки OmniDesk — проверь'));
    mailInp.addEventListener('input', save);

    // 2 · ТЕМА (дата в названии — автоматически)
    body.appendChild(lab(2, 'Тема'));
    const themeWrap = elt('div', 'display:flex;align-items:stretch;border:1.5px solid #CBD5E1;border-radius:9px;overflow:hidden;background:#fff;');
    const themeInp = elt('input', 'flex:1;min-width:0;border:0;outline:0;padding:8px 10px;font:600 12px ' + FONT + ';color:#111827;background:transparent;');
    themeInp.placeholder = 'коротко: опечатка, ошибка в уроке…';
    themeInp.value = _qcState.theme || '';
    const dateTag = elt('div', 'flex:0 0 auto;display:flex;align-items:center;padding:0 9px;background:#EEF2F7;color:#475569;font-weight:800;font-size:11px;border-left:1.5px solid #CBD5E1;white-space:nowrap;', dateStr);
    dateTag.title = 'дата добавляется в название карточки сама';
    themeWrap.appendChild(themeInp); themeWrap.appendChild(dateTag);
    body.appendChild(themeWrap);
    body.appendChild(elt('div', note, 'дата уже в названии — писать её не нужно'));
    themeInp.addEventListener('input', save);

    // 3 · КУРС
    body.appendChild(lab(3, 'Курс (программа студента)'));
    const courseRows = [{ label: '— выбери курс —', value: '' }];
    const courseCombo = combo(courseRows, 'начните вводить название курса…', _qcState.course || '');
    body.appendChild(courseCombo.el);
    const courseNote = elt('div', note, _qcState.course ? 'из карточки OmniDesk — сверяю со списком доски…' : '');
    body.appendChild(courseNote);
    courseCombo.onPick(save);
    faqLoadCourses().then(function (list) {
      list.forEach(function (c) { courseRows.push({ label: c, value: c }); });
      const cur = courseCombo.value.trim();
      if (!cur) { courseNote.textContent = ''; return; }
      if (list.indexOf(cur) !== -1) {
        courseNote.textContent = 'есть в списке доски ✓'; courseNote.style.color = '#16A34A'; return;
      }
      const best = list.find(function (c) { return faqSameCourse(c, cur); });
      if (best) {
        courseCombo.value = best; save();
        courseNote.textContent = 'подобрала по названию: ' + best + ' — проверь'; courseNote.style.color = '#B45309';
      } else {
        courseNote.textContent = 'в списке доски нет «' + cur + '» — выбери из списка'; courseNote.style.color = '#B45309';
      }
    }).catch(function () { courseNote.textContent = ''; });

    // ссылка на урок (методистам помогает быстрее найти)
    const linkLab = elt('div', 'font-size:11px;font-weight:800;color:#64748B;margin:12px 0 4px;', 'Ссылка на урок');
    body.appendChild(linkLab);
    const linkInp = elt('input', inCss); linkInp.placeholder = 'номер курса или https://academy-…';
    linkInp.value = _qcState.link || ''; body.appendChild(linkInp);
    linkInp.addEventListener('input', save);

    // 4 · ТЕКСТ ВОПРОСА
    body.appendChild(lab(4, 'Текст вопроса'));
    const qArea = elt('textarea', inCss + 'min-height:82px;resize:vertical;font-weight:500;line-height:1.4;');
    qArea.placeholder = 'скопируй сюда вопрос студента из переписки';
    qArea.value = _qcState.q || ''; body.appendChild(qArea);
    qArea.addEventListener('input', save);

    // 5 · ФАЙЛЫ — красивая кнопка + чипы + мультивыбор
    body.appendChild(lab(5, 'Файлы студента'));
    const fileInp = elt('input', 'display:none'); fileInp.type = 'file'; fileInp.multiple = true;
    const pickBtn = elt('div', 'display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;background:#EEF2F7;color:#334155;border:1.5px dashed #94A3B8;border-radius:8px;padding:12px 14px;font-weight:800;font-size:13px;line-height:1;cursor:pointer;', '📎 Прикрепить файлы');
    pickBtn.onmouseenter = function () { pickBtn.style.background = '#E2E8F0'; };
    pickBtn.onmouseleave = function () { pickBtn.style.background = '#EEF2F7'; };
    pickBtn.onclick = function () { fileInp.click(); };
    const chips = elt('div', 'display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;');
    body.appendChild(pickBtn); body.appendChild(fileInp); body.appendChild(chips);
    function drawChips() {
      chips.innerHTML = '';
      _qcState.files.forEach(function (f, i) {
        const c = elt('span', 'display:inline-flex;align-items:center;gap:5px;background:#E0F2FE;color:#075985;border-radius:999px;padding:3px 6px 3px 10px;font-size:10.5px;font-weight:800;max-width:100%;');
        c.appendChild(elt('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px;', f.name));
        const xx = elt('span', 'cursor:pointer;font-weight:900;color:#0369A1;padding:0 2px;', '×');
        xx.onclick = function () { _qcState.files.splice(i, 1); drawChips(); };
        c.appendChild(xx);
        chips.appendChild(c);
      });
      pickBtn.textContent = _qcState.files.length ? ('📎 Добавить ещё (' + _qcState.files.length + ')') : '📎 Прикрепить файлы';
    }
    fileInp.addEventListener('change', function () {
      Array.from(fileInp.files).forEach(function (f) { _qcState.files.push(f); });
      fileInp.value = '';
      drawChips();
    });
    drawChips();

    const status = elt('div', 'font-size:11px;font-weight:700;line-height:1.45;margin-top:12px;white-space:pre-wrap;');
    const btn = elt('div', 'margin-top:10px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12.5px;padding:10px 0;border-radius:8px;cursor:pointer;', 'Добавить на доску');
    const copyBtn = elt('div', 'margin-top:7px;text-align:center;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;cursor:pointer;display:none;', '🔗 Скопировать ссылку на карточку');
    body.appendChild(btn); body.appendChild(copyBtn); body.appendChild(status);

    // если карточку уже создавали в этой сессии — показать кнопку копирования сразу
    function armCopy(url) {
      copyBtn.style.display = 'block';
      copyBtn.onclick = function () { copyText(url); toast('Ссылка на карточку скопирована'); };
    }
    if (_qcState.lastUrl) {
      armCopy(_qcState.lastUrl);
      status.style.color = '#16A34A';
      status.textContent = '😻 Последняя карточка создана.';
      const a = elt('a', 'display:inline-block;margin-top:5px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть в Notion →');
      a.href = _qcState.lastUrl; a.target = '_blank'; a.rel = 'noopener';
      status.appendChild(document.createElement('br')); status.appendChild(a);
    }

    let busy = false;
    btn.onclick = async function () {
      if (busy) return;
      save();
      const theme = themeInp.value.trim();
      const course = courseCombo.value.trim();
      const link = linkInp.value.trim();
      const mail = mailInp.value.trim();
      const question = qArea.value.trim();
      if (!theme) { toast('Впиши тему'); themeInp.focus(); return; }
      if (!question) { toast('Впиши текст вопроса'); qArea.focus(); return; }
      const title = theme + '. ' + dateStr;
      const files = _qcState.files.slice();
      if (!window.confirm('Создать карточку на доске Notion?\n\n' + title + '\nПочта: ' + (mail || '—') +
        '\nКурс: ' + (course || '— не выбран —') + '\nУрок: ' + (link || '—') + '\nФайлов: ' + files.length)) return;

      busy = true; btn.style.opacity = '.55'; btn.textContent = 'Создаю карточку…';
      copyBtn.style.display = 'none'; status.style.color = '#6B7280'; status.textContent = '';
      try {
        const res = await notionCreateQuestion({ title: title, email: mail, course: course, lesson: link, question: question });
        let filesMsg = '';
        if (files.length) {
          btn.textContent = 'Загружаю файлы…';
          try {
            const infos = [];
            for (const f of files) { infos.push(await notionUploadFile(res.id, f)); }
            await notionAttachFiles(res.id, infos);
            filesMsg = '\nФайлы прикреплены (' + infos.length + ').';
          } catch (fe) {
            console.error('[eduson-helper] файлы не прикрепились:', fe);
            filesMsg = '\n⚠️ Файлы не прикрепились (' + (fe.message || fe) + ') — открой карточку и добавь вручную.';
          }
        }
        status.style.color = '#16A34A';
        status.textContent = '😻 Карточка создана.' + filesMsg;
        const a = elt('a', 'display:inline-block;margin-top:6px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть карточку в Notion →');
        a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
        status.appendChild(document.createElement('br')); status.appendChild(a);
        _qcState.lastUrl = res.url;
        armCopy(res.url);
        // очистить поля (и в _qcState, и в DOM), ссылку оставить
        _qcState.theme = ''; _qcState.link = ''; _qcState.q = ''; _qcState.files = [];
        themeInp.value = ''; linkInp.value = ''; qArea.value = ''; drawChips();
      } catch (e) {
        console.error('[eduson-helper] создание карточки Notion:', e);
        status.style.color = '#DC2626';
        status.textContent = (e.message === 'NOAUTH')
          ? '🙀 Notion не пустил. Открой app.notion.com в соседней вкладке, войди, вернись, попробуй снова.'
          : ('🙀 Не получилось создать карточку.\n' + (e.message || e) + '\n\nНажми F12 → вкладка Console, скопируй красные строки и пришли мне.');
      }
      busy = false; btn.style.opacity = '1'; btn.textContent = 'Добавить на доску';
    };
  }

  /* ---------- под-вкладка «Ревью резюме» ----------
     Наталья: «Всю информацию по студенту можно взять из карточки омни. Больше ничего не
     вписывается» — только ФИО/почта/курс из карточки OmniDesk (можно поправить, если магнит
     ошибся) + файл резюме. Карточка всегда уходит в столбец To-do (Status = «Not started»),
     дату и автора-куратора Notion проставляет сам. */
  function renderQResume(body) {
    const lab = function (n, t) {
      const d = elt('div', 'display:flex;align-items:baseline;gap:6px;margin:12px 0 4px;');
      d.appendChild(elt('span', 'flex:0 0 auto;width:16px;height:16px;border-radius:50%;background:' + ACC + ';color:#fff;font-size:9px;font-weight:900;display:flex;align-items:center;justify-content:center;', String(n)));
      d.appendChild(elt('span', 'font-size:12px;font-weight:800;color:#1F2937;', t));
      return d;
    };
    const inCss = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #CBD5E1;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;background:#fff;';
    const note = 'font-size:10px;color:#94A3B8;font-weight:600;margin-top:3px;';

    if (!Array.isArray(_qrState.files)) _qrState.files = [];
    if (_qrState.name == null) _qrState.name = readUser().name || '';
    if (_qrState.mail == null) _qrState.mail = readUser().email || '';
    if (_qrState.course == null) _qrState.course = readCourse() || '';
    function save() {
      _qrState.name = nameInp.value;
      _qrState.mail = mailInp.value;
      _qrState.course = courseInp.value;
    }

    body.appendChild(elt('div', 'font-size:10.5px;color:#64748B;font-weight:700;line-height:1.4;', 'Новая карточка на доске «Ревью резюме студентов» — сразу в To-do'));

    // 1 · ФИО (заголовок карточки)
    body.appendChild(lab(1, 'ФИО студента'));
    const nameInp = elt('input', inCss); nameInp.placeholder = 'Фамилия Имя Отчество';
    nameInp.value = _qrState.name || ''; body.appendChild(nameInp);
    body.appendChild(elt('div', note, 'подставлено из карточки OmniDesk — проверь'));
    nameInp.addEventListener('input', save);

    // 2 · ПОЧТА
    body.appendChild(lab(2, 'Почта студента'));
    const mailInp = elt('input', inCss); mailInp.placeholder = 'client@mail.ru';
    mailInp.value = _qrState.mail || ''; body.appendChild(mailInp);
    body.appendChild(elt('div', note, 'подставлена из карточки OmniDesk — проверь'));
    mailInp.addEventListener('input', save);

    // 3 · ТОЧНОЕ НАЗВАНИЕ КУРСА
    body.appendChild(lab(3, 'Точное название курса'));
    const courseInp = elt('input', inCss); courseInp.placeholder = 'название курса, который студент прошёл';
    courseInp.value = _qrState.course || ''; body.appendChild(courseInp);
    body.appendChild(elt('div', note, 'подставлено из карточки OmniDesk — HR просит указывать точно, проверь'));
    courseInp.addEventListener('input', save);

    // 4 · ФАЙЛ РЕЗЮМЕ
    body.appendChild(lab(4, 'Файл резюме'));
    const fileInp = elt('input', 'display:none'); fileInp.type = 'file'; fileInp.multiple = true;
    const pickBtn = elt('div', 'display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;background:#EEF2F7;color:#334155;border:1.5px dashed #94A3B8;border-radius:8px;padding:12px 14px;font-weight:800;font-size:13px;line-height:1;cursor:pointer;', '📎 Прикрепить резюме');
    pickBtn.onmouseenter = function () { pickBtn.style.background = '#E2E8F0'; };
    pickBtn.onmouseleave = function () { pickBtn.style.background = '#EEF2F7'; };
    pickBtn.onclick = function () { fileInp.click(); };
    const chips = elt('div', 'display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;');
    body.appendChild(pickBtn); body.appendChild(fileInp); body.appendChild(chips);
    body.appendChild(elt('div', note, 'без файла резюме HR ревью делать не будет — прикрепи обязательно'));
    function drawChips() {
      chips.innerHTML = '';
      _qrState.files.forEach(function (f, i) {
        const c = elt('span', 'display:inline-flex;align-items:center;gap:5px;background:#E0F2FE;color:#075985;border-radius:999px;padding:3px 6px 3px 10px;font-size:10.5px;font-weight:800;max-width:100%;');
        c.appendChild(elt('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px;', f.name));
        const xx = elt('span', 'cursor:pointer;font-weight:900;color:#0369A1;padding:0 2px;', '×');
        xx.onclick = function () { _qrState.files.splice(i, 1); drawChips(); };
        c.appendChild(xx);
        chips.appendChild(c);
      });
      pickBtn.textContent = _qrState.files.length ? ('📎 Добавить ещё (' + _qrState.files.length + ')') : '📎 Прикрепить резюме';
    }
    fileInp.addEventListener('change', function () {
      Array.from(fileInp.files).forEach(function (f) { _qrState.files.push(f); });
      fileInp.value = '';
      drawChips();
    });
    drawChips();

    const status = elt('div', 'font-size:11px;font-weight:700;line-height:1.45;margin-top:12px;white-space:pre-wrap;');
    const btn = elt('div', 'margin-top:10px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12.5px;padding:10px 0;border-radius:8px;cursor:pointer;', 'Добавить на доску');
    const copyBtn = elt('div', 'margin-top:7px;text-align:center;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;cursor:pointer;display:none;', '🔗 Скопировать ссылку на карточку');
    body.appendChild(btn); body.appendChild(copyBtn); body.appendChild(status);

    function armCopy(url) {
      copyBtn.style.display = 'block';
      copyBtn.onclick = function () { copyText(url); toast('Ссылка на карточку скопирована'); };
    }
    if (_qrState.lastUrl) {
      armCopy(_qrState.lastUrl);
      status.style.color = '#16A34A';
      status.textContent = '😻 Последняя карточка создана.';
      const a = elt('a', 'display:inline-block;margin-top:5px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть в Notion →');
      a.href = _qrState.lastUrl; a.target = '_blank'; a.rel = 'noopener';
      status.appendChild(document.createElement('br')); status.appendChild(a);
    }

    let busy = false;
    btn.onclick = async function () {
      if (busy) return;
      save();
      const name = nameInp.value.trim();
      const mail = mailInp.value.trim();
      const course = courseInp.value.trim();
      const files = _qrState.files.slice();
      if (!name) { toast('Впиши ФИО студента'); nameInp.focus(); return; }
      if (!files.length) { toast('Прикрепи файл резюме'); return; }
      if (!window.confirm('Создать карточку на доске «Ревью резюме студентов» (столбец To-do)?\n\n' +
        name + '\nПочта: ' + (mail || '—') + '\nКурс: ' + (course || '— не указан —') + '\nФайлов: ' + files.length)) return;

      busy = true; btn.style.opacity = '.55'; btn.textContent = 'Создаю карточку…';
      copyBtn.style.display = 'none'; status.style.color = '#6B7280'; status.textContent = '';
      try {
        const res = await notionCreateResumeCard({ name: name, email: mail, course: course });
        let filesMsg = '';
        btn.textContent = 'Загружаю файл…';
        try {
          const infos = [];
          for (const f of files) { infos.push(await notionUploadResumeFile(res.id, f)); }
          await notionAttachResumeFile(res.id, infos);
          filesMsg = '\nФайл прикреплён (' + infos.length + ').';
        } catch (fe) {
          console.error('[eduson-helper] резюме не прикрепилось:', fe);
          filesMsg = '\n⚠️ Файл не прикрепился (' + (fe.message || fe) + ') — открой карточку и добавь вручную.';
        }
        status.style.color = '#16A34A';
        status.textContent = '😻 Карточка создана.' + filesMsg;
        const a = elt('a', 'display:inline-block;margin-top:6px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть карточку в Notion →');
        a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
        status.appendChild(document.createElement('br')); status.appendChild(a);
        _qrState.lastUrl = res.url;
        armCopy(res.url);
        _qrState.files = [];
        drawChips();
      } catch (e) {
        console.error('[eduson-helper] создание карточки «Ревью резюме»:', e);
        status.style.color = '#DC2626';
        status.textContent = (e.message === 'NOAUTH')
          ? '🙀 Notion не пустил. Открой app.notion.com в соседней вкладке, войди, вернись, попробуй снова.'
          : ('🙀 Не получилось создать карточку.\n' + (e.message || e) + '\n\nНажми F12 → вкладка Console, скопируй красные строки и пришли мне.');
      }
      busy = false; btn.style.opacity = '1'; btn.textContent = 'Добавить на доску';
    };
  }

  /* ---------- Notion: доска «Задачи» (консультации с экспертом) ----------
     Страница https://app.notion.com/p/eduson/820f229e40fb4bff965fbc7c844eec26 . Новая заявка = карточка по
     шаблону «Консультация с экспертом» в столбце Backlog. Поля: Name(title) / Почта клиента(email) /
     Заказчик(person = сам куратор) / Задача поставлена(date = сегодня) / Статус(status → «Backlog») /
     Files & media(file). «Исполнитель» и «Формат» копируем из самого шаблона (Катя и Кристина + «Консультации»).
     Тело карточки — нумерованный список из 5 пунктов, как в шаблоне. */
  const CONS_COLLECTION = 'a49eba5a-ce5f-4854-af43-e5e6469bf1df';
  const CONS_SPACE = '816a0709-d1b1-494e-8060-6340ffac6df1';
  const CONS_TEMPLATE = '768c0f38-696b-4a79-948a-ae3cbc3f0326';
  const CONS_FORM_URL = 'https://docs.google.com/spreadsheets/d/1fz6pH07mk5PuNhpTcTD91AMCnSFZuNJRlxL9PbX0fVA/edit?resourcekey=&gid=1576790497#gid=1576790497';
  var _consSchemaCache = null;
  var _cnState = { caseId: '', name: null, mail: null, type: '', problem: '', courses: null, files: [], lastUrl: '', lastCase: '' };
  async function consSchema() {
    if (_consSchemaCache) return _consSchemaCache;
    const j = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'collection', id: CONS_COLLECTION, spaceId: CONS_SPACE }, version: -1 }] });
    const rec = j.recordMap.collection[CONS_COLLECTION];
    const cv = (rec && rec.value && rec.value.value) ? rec.value.value : (rec && rec.value) || {};
    _consSchemaCache = { raw: cv.schema || {}, parent_id: cv.parent_id || '' };
    return _consSchemaCache;
  }
  async function notionTxCons(operations) {
    const body = { requestId: nUid(), transactions: [{ id: nUid(), spaceId: CONS_SPACE, operations: operations }] };
    try { return await notionWrite('saveTransactionsFanout', body); }
    catch (e1) {
      if (e1.message === 'NOAUTH') throw e1;
      try { return await notionWrite('saveTransactions', body); }
      catch (e2) {
        if (e2.message === 'NOAUTH') throw e2;
        console.warn('[eduson-helper] обе транзакции (консультация) не прошли:', e1.message, '||', e2.message);
        throw e2;
      }
    }
  }
  // «Исполнитель» и «Формат» из шаблона (не прочиталось — карточка создастся без них)
  async function consTemplateProps(schema) {
    try {
      const j = await notionPost('syncRecordValues', { requests: [{ pointer: { table: 'block', id: CONS_TEMPLATE, spaceId: CONS_SPACE }, version: -1 }] });
      const rec = j.recordMap.block[CONS_TEMPLATE];
      const b = (rec && rec.value && rec.value.value) ? rec.value.value : (rec && rec.value) || {};
      const out = {};
      [['исполнитель'], ['формат']].forEach(function (nm) {
        const pr = faqProp(schema, nm);
        if (pr && b.properties && b.properties[pr.id]) out[pr.id] = b.properties[pr.id];
      });
      return out;
    } catch (e) { console.warn('[eduson-helper] шаблон консультации не прочитался:', e); return {}; }
  }
  // d = {name, email, typeText, courses, filesCount}. → {id, url, bodyOk}
  async function notionCreateConsult(d) {
    const me = await notionMe();
    const schema = await consSchema();
    const seg = function (txt) { return [[String(txt == null ? '' : txt)]]; };
    const today = new Date();
    const props = { title: seg('Консультация с экспертом ' + p2(today.getDate()) + '.' + p2(today.getMonth() + 1) + '.' + today.getFullYear()) };
    const pMail = faqProp(schema, ['почта клиента', 'почта студента', 'email']);
    const pWho = faqProp(schema, ['заказчик']);
    const pDate = faqProp(schema, ['задача поставлена']);
    const pStatus = faqProp(schema, ['статус', 'status']);
    if (pMail && d.email) props[pMail.id] = seg(d.email);
    if (pWho && pWho.type === 'person' && me) props[pWho.id] = [['‣', [['u', me]]]];
    if (pDate && pDate.type === 'date') {
      const dd = new Date();
      props[pDate.id] = [['‣', [['d', { type: 'date', start_date: dd.getFullYear() + '-' + p2(dd.getMonth() + 1) + '-' + p2(dd.getDate()) }]]]];
    }
    if (pStatus && pStatus.type === 'status') props[pStatus.id] = seg('Backlog');
    const tp = await consTemplateProps(schema);
    Object.keys(tp).forEach(function (k) { props[k] = tp[k]; });

    const NEW = nUid();
    const now = Date.now();
    const mkOps = function (withBody) {
      const ops = [{
        pointer: { table: 'block', id: NEW, spaceId: CONS_SPACE }, path: [], command: 'set', args: {
          type: 'page', id: NEW, version: 1, alive: true,
          parent_id: CONS_COLLECTION, parent_table: 'collection', space_id: CONS_SPACE,
          properties: props, created_time: now, last_edited_time: now
        }
      }];
      if (!withBody) return ops;
      // 5 нумерованных пунктов, как в шаблоне
      const items = [
        [['Имя и фамилия студента: '], [d.name, [['b']]]],
        [['Тип консультации: '], [d.typeText, [['b']]]],
        [['Ссылка на google-таблицу с анкетой для консультации: '], [CONS_FORM_URL, [['a', CONS_FORM_URL]]]],
        [['Ссылки/файлы от студента, если присылал куратору в личных сообщениях: '],
          [d.filesCount ? ('файлы приложены к карточке (поле «Files & media»), ' + d.filesCount + ' шт.') : 'нет', [['b']]]],
        [['На каком курсе учится, какой % курса прошел, на каких курсах учился раньше:\n'], [d.courses || '—', [['b']]]]
      ];
      let prev = null;
      items.forEach(function (rt) {
        const bid = nUid();
        ops.push({
          pointer: { table: 'block', id: bid, spaceId: CONS_SPACE }, path: [], command: 'set', args: {
            type: 'numbered_list', id: bid, version: 1, alive: true,
            parent_id: NEW, parent_table: 'block', space_id: CONS_SPACE,
            properties: { title: rt }, created_time: now, last_edited_time: now
          }
        });
        ops.push({ pointer: { table: 'block', id: NEW, spaceId: CONS_SPACE }, path: ['content'], command: 'listAfter', args: prev ? { id: bid, after: prev } : { id: bid } });
        prev = bid;
      });
      return ops;
    };
    let bodyOk = true;
    try { await notionTxCons(mkOps(true)); }
    catch (e) {
      if (e.message === 'NOAUTH') throw e;
      console.warn('[eduson-helper] карточка с телом не прошла, создаю без тела:', e);
      bodyOk = false;
      await notionTxCons(mkOps(false));
    }
    console.log('[eduson-helper] карточка «Консультация» создана:', NEW);
    return { id: NEW, url: 'https://www.notion.so/' + NEW.replace(/-/g, ''), bodyOk: bodyOk };
  }
  async function notionUploadConsFile(cardId, file) {
    const info = await notionPost('getUploadFileUrl', {
      bucket: 'secure', name: file.name || ('file-' + Date.now()),
      contentType: file.type || 'application/octet-stream',
      record: { table: 'block', id: cardId, spaceId: CONS_SPACE }
    });
    const putUrl = info.signedPutUrl || info.signedUploadUrl;
    const finalUrl = info.url;
    if (!putUrl || !finalUrl) throw new Error('Notion не дал ссылку для загрузки');
    await new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'PUT', url: putUrl, data: file, timeout: 90000,
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        onload: function (r) { (r.status >= 200 && r.status < 300) ? resolve() : reject(new Error('хранилище ответило ' + r.status)); },
        onerror: function () { reject(new Error('сеть при загрузке файла')); },
        ontimeout: function () { reject(new Error('файл грузился слишком долго')); }
      });
    });
    return { name: file.name || 'файл', url: finalUrl };
  }
  async function notionAttachConsFiles(cardId, infos) {
    const schema = await consSchema();
    const pf = faqProp(schema, ['files & media', 'files']);
    if (!pf) throw new Error('поле «Files & media» не нашлось');
    const val = [];
    infos.forEach(function (f, i) { if (i) val.push([',']); val.push([f.name, [['a', f.url]]]); });
    await notionTxCons(notionSetPropOps(CONS_SPACE, cardId, pf.id, val));
  }

  // Курс, % и прошлые курсы студента: суб-аккаунт под курс карточки → кабинет → план → «Пройдено N%»
  // (как в «Подборе курса»). Прошлые курсы = остальные планы кабинета + остальные суб-аккаунты суперюзера.
  async function consLoadCourses() {
    const a = await resolveStudentAccount();
    const d = await accountLessons(a.uid, a.course);
    let pct = '';
    try { pct = await planPct(d.planKey); } catch (e) { if (e.message === 'NOAUTH') throw e; }
    const cur = d.planName || a.course || '';
    const seen = {}; seen[docNorm(cur)] = 1; if (a.course) seen[docNorm(a.course)] = 1;
    const prev = [];
    const add = function (n) { const k = docNorm(n); if (n && k && !seen[k]) { seen[k] = 1; prev.push(n); } };
    (d.plans || []).forEach(function (p) { add(p.name); });
    (a.subs || []).forEach(function (s) { add(s.company); });
    let t = 'Сейчас: ' + (cur || '— не определила —') + (pct !== '' ? ' — пройдено ' + pct + '%' : ' — % не нашла, впиши');
    t += '\nРаньше: ' + (prev.length ? prev.join('; ') : 'нет');
    return t;
  }

  function consChatText(cardUrl, caseUrl, paid) {
    const PAID = 'Заявка платная, ждем итоговую стоимость, чтобы студент мог оплатить.';
    const head = '@ededlovskaya  @ChristinaErnandez. Добрый день! Поступила новая ';
    const tail = ' на консультацию.' + (paid ? ' ' + PAID : '') + ' Возьмите в работу, пожалуйста.\n\n';
    const plain = head + 'заявка (' + cardUrl + ')' + tail + 'Омнидеск (' + caseUrl + ').';
    const esc = function (x) { return String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); };
    const html = '<p>@ededlovskaya&nbsp; @ChristinaErnandez. Добрый день! Поступила новая <a href="' + esc(cardUrl) + '">заявка</a>' +
      ' на консультацию.' + (paid ? ' ' + PAID : '') + ' Возьмите в работу, пожалуйста.</p><p>&nbsp;</p><p><a href="' + esc(caseUrl) + '">Омнидеск</a>.</p>';
    return { plain: plain, html: html };
  }

  /* ---------- под-вкладка «Консультация» (рисуется и тянет данные только при открытии) ---------- */
  function renderQConsult(body) {
    const lab = function (n, t) {
      const d = elt('div', 'display:flex;align-items:baseline;gap:6px;margin:12px 0 4px;');
      d.appendChild(elt('span', 'flex:0 0 auto;width:16px;height:16px;border-radius:50%;background:' + ACC + ';color:#fff;font-size:9px;font-weight:900;display:flex;align-items:center;justify-content:center;', String(n)));
      d.appendChild(elt('span', 'font-size:12px;font-weight:800;color:#1F2937;', t));
      return d;
    };
    const inCss = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #CBD5E1;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;background:#fff;';
    const note = 'font-size:10px;color:#94A3B8;font-weight:600;margin-top:3px;';
    const caseId = (location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || location.pathname;
    if (_cnState.caseId !== caseId) {   // другое обращение — начинаем с чистого листа
      _cnState = { caseId: caseId, name: null, mail: null, type: '', problem: '', courses: null, files: [], lastUrl: '', lastCase: '' };
    }
    const u = readUser();
    if (_cnState.name == null) _cnState.name = u.name || '';
    if (_cnState.mail == null) _cnState.mail = u.email || '';
    function save() {
      _cnState.name = nameInp.value; _cnState.mail = mailInp.value;
      _cnState.problem = probInp.value; _cnState.courses = coursesInp.value;
    }

    body.appendChild(elt('div', 'font-size:10.5px;color:#64748B;font-weight:700;line-height:1.4;', 'Заявка на консультацию с экспертом → карточка на доске «Задачи» (Backlog) и готовое сообщение в чат консультаций'));

    body.appendChild(lab(1, 'Имя и фамилия студента'));
    const nameInp = elt('input', inCss); nameInp.placeholder = 'Фамилия Имя';
    nameInp.value = _cnState.name || ''; body.appendChild(nameInp);
    body.appendChild(elt('div', note, 'из карточки OmniDesk — проверь'));

    body.appendChild(lab(2, 'Почта клиента'));
    const mailInp = elt('input', inCss); mailInp.placeholder = 'client@mail.ru';
    mailInp.value = _cnState.mail || ''; body.appendChild(mailInp);
    body.appendChild(elt('div', note, 'из карточки OmniDesk — проверь'));

    body.appendChild(lab(3, 'Тип консультации'));
    const typeRow = elt('div', 'display:flex;gap:5px;');
    const TYPES = ['подарочная', 'платная', 'проблемная'];
    const typeBtns = TYPES.map(function (t) {
      const b = elt('div', 'flex:1;text-align:center;cursor:pointer;font-weight:800;font-size:11px;padding:7px 2px;border-radius:8px;border:1.5px solid ' + ACC_BD + ';', t);
      b.onclick = function () { _cnState.type = t; paintType(); };
      typeRow.appendChild(b); return b;
    });
    body.appendChild(typeRow);
    const probInp = elt('textarea', inCss + 'margin-top:6px;min-height:58px;resize:vertical;display:none;');
    probInp.placeholder = 'В чём заключается негатив студента?';
    probInp.value = _cnState.problem || ''; body.appendChild(probInp);
    function paintType() {
      typeBtns.forEach(function (b, i) {
        const on = TYPES[i] === _cnState.type;
        b.style.background = on ? ACC : '#fff'; b.style.color = on ? '#fff' : ACC;
      });
      probInp.style.display = _cnState.type === 'проблемная' ? 'block' : 'none';
    }
    paintType();

    body.appendChild(lab(4, 'Ссылки/файлы от студента'));
    const fileInp = elt('input', 'display:none'); fileInp.type = 'file'; fileInp.multiple = true;
    const pickBtn = elt('div', 'display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;background:#EEF2F7;color:#334155;border:1.5px dashed #94A3B8;border-radius:8px;padding:12px 14px;font-weight:800;font-size:13px;line-height:1;cursor:pointer;', '📎 Прикрепить файлы');
    pickBtn.onclick = function () { fileInp.click(); };
    const chips = elt('div', 'display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;');
    body.appendChild(pickBtn); body.appendChild(fileInp); body.appendChild(chips);
    body.appendChild(elt('div', note, 'если студент присылал что-то в личных сообщениях; если нет — пропусти'));
    function drawChips() {
      chips.innerHTML = '';
      _cnState.files.forEach(function (f, i) {
        const c = elt('span', 'display:inline-flex;align-items:center;gap:5px;background:#E0F2FE;color:#075985;border-radius:999px;padding:3px 6px 3px 10px;font-size:10.5px;font-weight:800;max-width:100%;');
        c.appendChild(elt('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px;', f.name));
        const xx = elt('span', 'cursor:pointer;font-weight:900;color:#0369A1;padding:0 2px;', '×');
        xx.onclick = function () { _cnState.files.splice(i, 1); drawChips(); };
        c.appendChild(xx); chips.appendChild(c);
      });
      pickBtn.textContent = _cnState.files.length ? ('📎 Добавить ещё (' + _cnState.files.length + ')') : '📎 Прикрепить файлы';
    }
    fileInp.addEventListener('change', function () {
      Array.from(fileInp.files).forEach(function (f) { _cnState.files.push(f); });
      fileInp.value = ''; drawChips();
    });
    drawChips();

    body.appendChild(lab(5, 'Курс, % и прошлые курсы'));
    const coursesInp = elt('textarea', inCss + 'min-height:66px;resize:vertical;');
    coursesInp.placeholder = 'Сейчас: … — пройдено N%\nРаньше: …';
    body.appendChild(coursesInp);
    const cNote = elt('div', note, '');
    body.appendChild(cNote);
    const reload = elt('div', 'display:inline-block;margin-top:5px;font-size:10.5px;font-weight:800;color:' + ACC + ';cursor:pointer;', '↻ подтянуть из админки заново');
    body.appendChild(reload);
    function loadCourses() {
      cNote.style.color = '#94A3B8'; cNote.textContent = 'Смотрю в админке курсы и процент…';
      consLoadCourses().then(function (t) {
        coursesInp.value = t; _cnState.courses = t;
        cNote.textContent = '';
      }).catch(function (e) {
        cNote.style.color = '#B45309';
        cNote.textContent = (e && e.message === 'NOAUTH')
          ? 'Не пустило в админку — открой её в соседней вкладке, войди и нажми «подтянуть заново». Или впиши руками.'
          : ('Не подтянулось (' + ((e && e.message) || 'ошибка') + ') — впиши руками.');
      });
    }
    if (_cnState.courses == null) loadCourses(); else { coursesInp.value = _cnState.courses; cNote.textContent = 'можно поправить'; }
    reload.onclick = loadCourses;
    [nameInp, mailInp, probInp, coursesInp].forEach(function (i) { i.addEventListener('input', save); });

    const status = elt('div', 'font-size:11px;font-weight:700;line-height:1.45;margin-top:12px;white-space:pre-wrap;');
    const btn = elt('div', 'margin-top:10px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12.5px;padding:10px 0;border-radius:8px;cursor:pointer;', 'Создать заявку в Notion');
    const chatBtn = elt('div', 'margin-top:7px;text-align:center;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;cursor:pointer;display:none;', '💬 Скопировать сообщение в чат консультаций');
    const linkBtn = elt('div', 'margin-top:7px;text-align:center;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;cursor:pointer;display:none;', '🔗 Скопировать ссылку на карточку');
    body.appendChild(btn); body.appendChild(linkBtn); body.appendChild(chatBtn); body.appendChild(status);
    function armChat(cardUrl, caseUrl, paid) {
      linkBtn.style.display = 'block';
      linkBtn.onclick = function () { copyText(cardUrl); toast('Ссылка на карточку скопирована'); };
      chatBtn.style.display = 'block';
      chatBtn.onclick = function () {
        const m = consChatText(cardUrl, caseUrl, paid);
        copyRich(m.plain, m.html);
        toast('Сообщение скопировано — «заявка» и «Омнидеск» со ссылками');
      };
    }
    function showLast() {
      status.style.color = '#16A34A';
      const a = elt('a', 'display:inline-block;margin-top:5px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть карточку в Notion →');
      a.href = _cnState.lastUrl; a.target = '_blank'; a.rel = 'noopener';
      status.appendChild(document.createElement('br')); status.appendChild(a);
    }
    if (_cnState.lastUrl) {
      armChat(_cnState.lastUrl, _cnState.lastCase, _cnState.lastPaid);
      status.textContent = '😻 Заявка по этому обращению уже создана.'; showLast();
    }

    let busy = false;
    btn.onclick = async function () {
      if (busy) return;
      save();
      const name = nameInp.value.trim(), mail = mailInp.value.trim();
      const type = _cnState.type, problem = probInp.value.trim();
      const courses = coursesInp.value.trim();
      const files = _cnState.files.slice();
      if (!name) { toast('Впиши имя и фамилию студента'); nameInp.focus(); return; }
      if (!type) { toast('Выбери тип консультации'); return; }
      if (type === 'проблемная' && !problem) { toast('Опиши, в чём негатив студента'); probInp.focus(); return; }
      if (_cnState.lastUrl && !window.confirm('По этому обращению заявка уже создана. Создать ещё одну?')) return;
      if (!window.confirm('Создать заявку на консультацию (доска «Задачи», Backlog)?\n\n' + name + '\nПочта: ' + (mail || '—') +
        '\nТип: ' + type + '\nФайлов: ' + files.length)) return;
      const typeText = type === 'проблемная' ? ('проблемная: ' + problem) : type;
      const caseUrl = location.origin + location.pathname;

      busy = true; btn.style.opacity = '.55'; btn.textContent = 'Создаю карточку…';
      chatBtn.style.display = 'none'; linkBtn.style.display = 'none'; status.style.color = '#6B7280'; status.textContent = '';
      try {
        const res = await notionCreateConsult({ name: name, email: mail, typeText: typeText, courses: courses, filesCount: files.length });
        let msg = '😻 Карточка создана.';
        if (!res.bodyOk) msg += '\n⚠️ Текст внутри карточки не записался — открой её и впиши пункты руками.';
        if (files.length) {
          btn.textContent = 'Загружаю файлы…';
          try {
            const infos = [];
            for (const f of files) { infos.push(await notionUploadConsFile(res.id, f)); }
            await notionAttachConsFiles(res.id, infos);
            msg += '\nФайлы прикреплены (' + infos.length + ').';
          } catch (fe) {
            console.error('[eduson-helper] файлы консультации не прикрепились:', fe);
            msg += '\n⚠️ Файлы не прикрепились (' + (fe.message || fe) + ') — добавь вручную.';
          }
        }
        status.style.color = '#16A34A'; status.textContent = msg;
        _cnState.lastUrl = res.url; _cnState.lastCase = caseUrl; _cnState.lastPaid = (type === 'платная'); _cnState.files = []; drawChips();
        showLast();
        armChat(res.url, caseUrl, _cnState.lastPaid);
        status.appendChild(document.createElement('br'));
        status.appendChild(elt('span', 'font-size:10.5px;color:#64748B;', 'Теперь скопируй сообщение кнопкой выше и отправь в чат «Обсуждение консультаций».'));
      } catch (e) {
        console.error('[eduson-helper] создание заявки на консультацию:', e);
        status.style.color = '#DC2626';
        status.textContent = (e.message === 'NOAUTH')
          ? '🙀 Notion не пустил. Открой app.notion.com в соседней вкладке, войди, вернись, попробуй снова.'
          : ('🙀 Не получилось создать карточку.\n' + (e.message || e) + '\n\nНажми F12 → вкладка Console, скопируй красные строки и пришли мне.');
      }
      busy = false; btn.style.opacity = '1'; btn.textContent = 'Создать заявку в Notion';
    };
  }

  /* ==================== ВКЛАДКА «ДОКУМЕНТ» ====================
     Таблица «Длительность курсов», лист «Лист1». 21.12.2026 колонки переставили:
     A «Название компании», B часы, C срок, D «Ссылка на компанию», E «Сайт компании»,
     F «Наименование программы», G «Установленный флаг», H «Выдается по факту».
     Читаем по НАЗВАНИЯМ колонок (docSheetCols), а не по номерам: таблицу уже
     переставляли, и старый разбор показывал вместо документа ссылку на компанию.
     По умолчанию показываем документ по курсу из карточки OmniDesk; можно выбрать
     любой другой курс. */
  const DOC_SHEET_CSV =
    'https://docs.google.com/spreadsheets/d/1p0Yo4ikx_AegiJitKjgAiYN7ydpHcENIjT-3Xppkon4/gviz/tq?tqx=out:csv&gid=0';
  const DOC_FULL = {
    'ДПП': 'Диплом о профессиональной переподготовке',
    'УПК': 'Удостоверение о повышении квалификации',
  };
  // Таблица «Гарантия содействия в трудоустройстве»: блоки по группам —
  // заголовок группы (A — название, B — «Отправляем шаблон»), дальше в A — курсы
  // группы, в B (и C для оферты) — текст про гарантию для этой группы.
  const GUAR_SHEET_CSV =
    'https://docs.google.com/spreadsheets/d/1p0Yo4ikx_AegiJitKjgAiYN7ydpHcENIjT-3Xppkon4/gviz/tq?tqx=out:csv&gid=514855590';
  // Та же таблица, первый лист (gid=0): отсюда берём только раздел про ресейл.
  const RESALE_SHEET_CSV =
    'https://docs.google.com/spreadsheets/d/1XTS-f9ndG4J5StlnqZJK4GbSR1m6Vxq1LmRVoKlneeE/gviz/tq?tqx=out:csv&gid=0';
  // кириллические двойники латиницы → латиница: чтобы «1С-Разработчик» (омник)
  // и «1C-Разработчик — 112 часов» (таблица) считались одним курсом.
  const DOC_FOLD = { 'а':'a','е':'e','о':'o','р':'p','с':'c','х':'x','к':'k','м':'m','т':'t','н':'h','в':'b','у':'y','і':'i','ѕ':'s' };
  function docNorm(s) {
    return String(s || '').toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/(^|[^а-яё])про(?![а-яё])/g, '$1pro')   // «ПРО» кириллицей = «PRO» латиницей
      .replace(/[а-яіѕ]/g, function (ch) { return DOC_FOLD[ch] || ch; })
      .replace(/[^a-zа-я0-9]+/g, ' ').trim();
  }

  // Индексы колонок листа «Лист1» ищем по шапке: таблицу переставляли 21.12.2026
  // (добавили «Ссылка на компанию», «Сайт компании», «Установленный флаг», «Выдается по факту»).
  // Если шапку не узнали — старый формат A/B/C/D (наименование, часы, срок, тип диплома).
  function docSheetCols(rows) {
    for (let ri = 0; ri < Math.min(rows.length, 10); ri++) {
      const h = (rows[ri] || []).map(function (v) { return String(v || '').toLowerCase().replace(/\s+/g, ' ').trim(); });
      const col = function (re) { for (let i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; };
      const hours = col(/количеств.*часов/), program = col(/наименование программы/), company = col(/название компании/);
      if (hours === -1 || (program === -1 && company === -1)) continue;
      let doc = col(/выда[её]тся по факту/);
      if (doc === -1) doc = col(/тип диплома/);
      return {
        headerRow: ri, hours: hours, program: program, company: company,
        srok: col(/срок освоения/), doc: doc, flag: col(/установленный флаг/),
        companyUrl: col(/ссылка на компанию/), site: col(/сайт компании/)
      };
    }
    return { headerRow: 0, hours: 1, srok: 2, program: 0, company: -1, doc: 3, flag: -1, companyUrl: -1, site: -1 };
  }
  function docCell(r, i) { return i >= 0 ? String((r && r[i]) || '').trim() : ''; }
  // У строки таблицы два названия: «Название компании» (админка / поле «Курс» OmniDesk)
  // и «Наименование программы». Ищем и сравниваем по обоим.
  function docNames(it) {
    const out = [];
    [it.company, it.course].forEach(function (x) { if (x && out.indexOf(x) === -1) out.push(x); });
    return out;
  }

  function gmText(url) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET', url: url, timeout: 20000,
        onload: function (res) {
          if (res.status === 200) resolve(res.responseText || '');
          else if (res.status === 401 || res.status === 403 || res.status === 0) reject(new Error('NOAUTH'));
          else reject(new Error('код ' + res.status));
        },
        onerror: function () { reject(new Error('сеть')); },
        ontimeout: function () { reject(new Error('долго не отвечает')); },
      });
    });
  }

  // CSV gviz → массив строк (кавычки, запятые и переводы строк внутри полей).
  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  // Курсы ресейла (TeachMeSkills) — из старой таблицы «Академ.часы в курсах», раздел
  // «Курсы TechMeSkills»: A — курс («… — 224 часа»), B — ак. часы, C — ДПП/УПК, D — «Курс ресейла…».
  // Берём ТОЛЬКО ресейл, остальное из той таблицы не используем. Срока освоения там нет.
  function loadResaleDocs() {
    return gmText(RESALE_SHEET_CSV + '&_cb=' + Date.now()).then(function (csv) {
      if (/<!doctype|<html|accounts\.google\.com/i.test(csv.slice(0, 400))) throw new Error('NOAUTH');
      const out = []; let section = '';
      parseCsv(csv).forEach(function (r, idx) {
        const course = (r[0] || '').trim(), hours = (r[1] || '').trim(), doc = (r[2] || '').trim(), note = (r[3] || '').trim();
        if (!course || idx === 0) return;
        if (!hours && !doc && !note) { section = course; return; }
        if (!/ресейл/i.test(note) && !/te?a?chmeskills|ресейл/i.test(section)) return;
        // «DevOps-инженер — 224 часа» → «DevOps-инженер» (часы и так есть отдельным полем)
        const name = course.replace(/\s*[—–-]\s*\d+\s*час\S*\s*$/i, '').trim() || course;
        out.push({ course: name, doc: doc, hours: hours, srok: '', section: 'Ресейл TeachMeSkills', resale: true });
      });
      return out;
    });
  }

  let docMapCache = null; // { list:[{course,company,doc,hours,srok,section,flag,companyUrl,site,resale?}], byNorm:{} }
  function loadDocMap() {
    if (docMapCache) return Promise.resolve(docMapCache);
    return gmText(DOC_SHEET_CSV + '&_cb=' + Date.now()).then(function (csv) {
      if (/<!doctype|<html|accounts\.google\.com/i.test(csv.slice(0, 400))) throw new Error('NOAUTH');
      const rows = parseCsv(csv);
      const cols = docSheetCols(rows);
      const list = []; let section = '';
      rows.forEach(function (r, idx) {
        if (idx <= cols.headerRow) return;                       // строка заголовков
        const company = docCell(r, cols.company), program = docCell(r, cols.program);
        const name = program || company;
        const hours = docCell(r, cols.hours), srok = docCell(r, cols.srok), doc = docCell(r, cols.doc);
        if (!name) return;
        if (!hours && !srok && !doc) { section = name; return; } // раздел / подраздел (если появится)
        list.push({
          course: name, company: company || name, doc: doc, hours: hours, srok: srok, section: section,
          flag: docCell(r, cols.flag), companyUrl: docCell(r, cols.companyUrl), site: docCell(r, cols.site),
        });
      });
      if (!list.length) throw new Error('таблица пустая');
      // ресейл — отдельно; если он не прочитался, основная таблица всё равно работает
      return loadResaleDocs().catch(function (e) {
        console.warn('[eduson-helper] ресейл-курсы не прочитались:', e && e.message);
        return [];
      }).then(function (resale) {
        // Точное совпадение может прийти из любой из двух колонок-названий. «Название
        // компании» кладём первым (это то, что обычно стоит в поле «Курс» OmniDesk),
        // «Наименование программы» — вторым; если ключ уже занят — не перетираем.
        const byNorm = {};
        const put = function (name, it) { const k = docNorm(name); if (k && !byNorm[k]) byNorm[k] = it; };
        list.forEach(function (it) { put(it.company, it); });
        list.forEach(function (it) { put(it.course, it); });
        resale.forEach(function (it) { list.push(it); const k = docNorm(it.course); if (k) byNorm[k] = it; });
        docMapCache = { list: list, byNorm: byNorm };
        return docMapCache;
      });
    });
  }

  // Таблица «Гарантия трудоустройства» → группы { name, isGuarantee, courses[], lines[], offerLink, important }.
  let guarMapCache = null; // { groups:[...], byNorm:{}, defaultGroup }
  function loadGuarMap() {
    if (guarMapCache) return Promise.resolve(guarMapCache);
    return gmText(GUAR_SHEET_CSV + '&_cb=' + Date.now()).then(function (csv) {
      if (/<!doctype|<html|accounts\.google\.com/i.test(csv.slice(0, 400))) throw new Error('NOAUTH');
      const rows = parseCsv(csv);
      const groups = []; let cur = null;
      rows.forEach(function (r) {
        const a = (r[0] || '').trim(), b = (r[1] || '').trim(), c = (r[2] || '').trim();
        if (/^Отправляем шаблон/i.test(b)) {
          // «Новая гарантия содействия труд-ву» — тоже гарантия (просто другая оферта),
          // поэтому ищем слово «гарантия» в любом месте заголовка, а не только в начале.
          cur = { name: a, isGuarantee: /гаранти/i.test(a), courses: [], lines: [], offerLink: '', important: '', isDefault: false };
          groups.push(cur);
          return;
        }
        if (!cur) return;
        if (a === 'Все остальные продукты') cur.isDefault = true;
        else if (a) cur.courses.push(a);
        if (b) {
          if (/^Ссылка на оферту/i.test(b)) cur.offerLink = c;
          else if (/^❗/.test(b)) cur.important = b;
          else cur.lines.push(b);
        }
      });
      if (!groups.length) throw new Error('таблица пустая');
      const byNorm = {}; let defaultGroup = null;
      groups.forEach(function (g) {
        if (g.isDefault) defaultGroup = g;
        g.courses.forEach(function (co) { byNorm[docNorm(co)] = g; });
      });
      guarMapCache = { groups: groups, byNorm: byNorm, defaultGroup: defaultGroup };
      return guarMapCache;
    });
  }

  // Курс → группа гарантии (fuzzy, как matchDocCourse). Возвращает defaultGroup, если не нашла.
  function matchGuarantee(map, course) {
    const n = docNorm(course);
    if (!n) return map.defaultGroup;
    if (map.byNorm[n]) return map.byNorm[n];
    let a = null, aLen = 0;
    Object.keys(map.byNorm).forEach(function (k) {
      if (k.length >= 5 && n.indexOf(k) !== -1 && k.length > aLen) { a = map.byNorm[k]; aLen = k.length; }
    });
    if (a) return a;
    let b = null, bLen = 1e9;
    Object.keys(map.byNorm).forEach(function (k) {
      if (k.length >= 5 && n.length >= 5 && k.indexOf(n) !== -1 && k.length < bLen) { b = map.byNorm[k]; bLen = k.length; }
    });
    if (b) return b;
    return map.defaultGroup;
  }

  // Курс из карточки → запись таблицы. { item, exact } либо null.
  function matchDocCourse(map, course) {
    const n = docNorm(course);
    if (!n) return null;
    if (map.byNorm[n]) return { item: map.byNorm[n], exact: true };
    // а) запись таблицы целиком входит в курс из карточки (карточка = «... тариф Базовый») — самую длинную
    let a = null, aLen = 0;
    map.list.forEach(function (it) {
      docNames(it).forEach(function (nm) {
        const ni = docNorm(nm);
        if (ni && ni.length >= 5 && n.indexOf(ni) !== -1 && ni.length > aLen) { a = it; aLen = ni.length; }
      });
    });
    if (a) return { item: a, exact: false };
    // б) наоборот — курс из карточки входит в запись таблицы — самую короткую (ближе к запросу)
    let b = null, bLen = 1e9;
    map.list.forEach(function (it) {
      docNames(it).forEach(function (nm) {
        const ni = docNorm(nm);
        if (ni && n.length >= 5 && ni.indexOf(n) !== -1 && ni.length < bLen) { b = it; bLen = ni.length; }
      });
    });
    if (b) return { item: b, exact: false };
    // в) совпадение по значимым словам — только если совпало ≥2 (иначе не гадаем)
    const words = n.split(' ').filter(function (w) { return w.length >= 5; });
    if (words.length >= 2) {
      let hit = null, hs = 0;
      map.list.forEach(function (it) {
        const hay = docNames(it).map(docNorm).join(' ');
        const s = words.filter(function (w) { return hay.indexOf(w) !== -1; }).length;
        if (s > hs) { hs = s; hit = it; }
      });
      if (hit && hs >= 2) return { item: hit, exact: false };
    }
    return null;
  }

  function renderDoc(body) {
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:6px;', 'Документ по курсу'));
    const status = elt('div', 'font-size:11.5px;font-weight:700;color:#9CA3AF;', 'Загружаю таблицу…');
    body.appendChild(status);
    const result = elt('div', 'margin-top:8px;');
    body.appendChild(result);
    const guarBox = elt('div', 'margin-top:8px;');
    body.appendChild(guarBox);
    const searchLabel = elt('div', fieldLabel, 'Другой курс — печатай название');
    searchLabel.style.display = 'none';
    const search = elt('input', inputCss);
    search.type = 'search';
    search.placeholder = 'напр. финансовый аналитик';
    search.style.display = 'none';
    const listBox = elt('div', 'margin-top:4px;max-height:220px;overflow:auto;border:1px solid #EEF2F5;border-radius:9px;display:none;');
    body.appendChild(searchLabel);
    body.appendChild(search);
    body.appendChild(listBox);
    const legend = elt('div', 'margin-top:12px;font-size:10.5px;color:#9CA3AF;font-weight:600;line-height:1.6;white-space:pre-wrap;',
      'ДПП — диплом о профессиональной переподготовке\nУПК — удостоверение о повышении квалификации');
    body.appendChild(legend);

    function showItem(it, note, rawCourse) {
      result.innerHTML = '';
      if (!it) {
        result.appendChild(elt('div', 'font-weight:800;font-size:13px;color:#B45309;', 'Курс в таблице не нашла'));
        result.appendChild(elt('div', 'font-size:11.5px;color:#6B7280;font-weight:600;margin-top:3px;', 'Найди курс через поиск ниже.'));
      } else {
        const card = elt('div', 'border:1px solid ' + ACC_BD + ';background:#F0F9FF;border-radius:12px;padding:10px 12px;');
        card.appendChild(elt('div', 'font-size:11px;color:#6B7280;font-weight:700;line-height:1.35;', it.course));
        if (it.company && docNorm(it.company) !== docNorm(it.course)) {
          card.appendChild(elt('div', 'font-size:10px;color:#9CA3AF;font-weight:600;line-height:1.35;margin-top:1px;', 'компания: ' + it.company));
        }
        card.appendChild(elt('div', 'font-weight:900;font-size:17px;color:' + ACC_DEEP + ';margin-top:3px;', it.doc || 'документ не указан'));
        const meta = [];
        if (it.hours) meta.push(it.hours + ' ак. ч.');
        if (it.srok) meta.push(it.srok + ' дн. освоения');
        if (meta.length) card.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;margin-top:4px;', meta.join(' · ')));
        if (it.flag && it.flag !== 'Авто') {
          card.appendChild(elt('div', 'font-size:10.5px;color:#6B7280;font-weight:700;margin-top:4px;line-height:1.4;',
            'Установленный флаг: ' + it.flag + (docNorm(it.flag) !== docNorm(it.doc) ? ' — выдается по факту: ' + (it.doc || 'не указан') : '')));
        }
        if (it.resale) card.appendChild(elt('div', 'font-size:10.5px;color:#B45309;font-weight:700;margin-top:5px;line-height:1.4;', '🅿️ Курс ресейла (TeachMeSkills) — на нашей платформе его нет'));
        if (note) card.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:5px;line-height:1.4;', note));
        result.appendChild(card);
      }
      showGuarantee(it ? docNames(it).concat(rawCourse ? [rawCourse] : []) : [rawCourse]);
    }

    function guarCard(g) {
      const card = elt('div', 'border:1px solid ' + (g.isGuarantee ? '#BBF7D0' : '#E5E7EB') + ';background:' + (g.isGuarantee ? '#F0FDF4' : '#F9FAFB') + ';border-radius:12px;padding:10px 12px;');
      card.appendChild(elt('div', 'font-size:11px;color:#6B7280;font-weight:700;',
        g.isGuarantee ? '✅ Входит в гарантию трудоустройства' : 'ℹ️ Гарантии нет — обычная помощь в трудоустройстве'));
      card.appendChild(elt('div', 'font-weight:900;font-size:14px;color:' + (g.isGuarantee ? '#166534' : '#374151') + ';margin-top:3px;', g.name));
      if (g.lines.length) card.appendChild(elt('div', 'font-size:11px;color:#4B5563;font-weight:600;margin-top:6px;line-height:1.5;white-space:pre-wrap;', g.lines.join('\n')));
      if (g.offerLink) {
        const a = elt('a', 'display:inline-block;font-size:11px;font-weight:800;color:' + ACC + ';margin-top:6px;text-decoration:none;', 'Оферта →');
        a.href = g.offerLink; a.target = '_blank'; a.rel = 'noopener';
        card.appendChild(a);
      }
      if (g.important) card.appendChild(elt('div', 'font-size:10.5px;color:#B45309;font-weight:700;margin-top:6px;line-height:1.4;', g.important));
      return card;
    }

    let guarMapPromise = null;
    function showGuarantee(courseName) {
      guarBox.innerHTML = '';
      const names = (Array.isArray(courseName) ? courseName : [courseName]).filter(Boolean);
      if (!names.length) return;
      guarBox.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;', 'Проверяю гарантию трудоустройства…'));
      if (!guarMapPromise) guarMapPromise = loadGuarMap();
      guarMapPromise.then(function (map) {
        // У курса два названия (компания и программа) — гарантия может найтись по любому.
        // Если ни одно не попало в именную группу — показываем группу «Обычная помощь».
        let g = null;
        for (let i = 0; i < names.length && !g; i++) {
          const hit = matchGuarantee(map, names[i]);
          if (hit && !hit.isDefault) g = hit;
        }
        if (!g) g = map.defaultGroup;
        guarBox.innerHTML = '';
        if (g) guarBox.appendChild(guarCard(g));
      }).catch(function (e) {
        guarBox.innerHTML = '';
        guarBox.appendChild(elt('div', 'font-size:10.5px;color:#B45309;font-weight:700;',
          (e && e.message === 'NOAUTH')
            ? '🙀 Google не пустил на таблицу гарантий.'
            : '🙀 Не получилось прочитать таблицу гарантий (' + (e && e.message || 'ошибка') + ').'));
      });
    }

    loadDocMap().then(function (map) {
      status.style.display = 'none';
      searchLabel.style.display = '';
      search.style.display = '';

      function drawList() {
        const terms = docNorm(search.value).split(' ').filter(Boolean);
        listBox.innerHTML = '';
        if (!terms.length) { listBox.style.display = 'none'; return; }
        const hits = map.list.filter(function (it) {
          const hay = docNorm(it.course) + ' ' + docNorm(it.company) + ' ' + docNorm(it.section);
          return terms.every(function (t) { return hay.indexOf(t) !== -1; });
        }).slice(0, 60);
        if (!hits.length) {
          listBox.appendChild(elt('div', 'padding:9px 11px;font-size:11.5px;color:#9CA3AF;font-weight:700;', '😿 Ничего не найдено'));
        } else {
          hits.forEach(function (it) {
            const row = elt('div', 'padding:7px 11px;cursor:pointer;border-bottom:1px solid #F3F4F6;');
            row.appendChild(elt('div', 'font-size:12px;font-weight:700;color:#111827;line-height:1.3;', it.course));
            row.appendChild(elt('div', 'font-size:10.5px;color:#6B7280;font-weight:600;margin-top:1px;',
              (it.doc || 'документ не указан')
              + (it.company && docNorm(it.company) !== docNorm(it.course) ? '  ·  ' + it.company : '')
              + (it.section ? '  ·  ' + it.section : '')));
            row.onmouseenter = function () { row.style.background = '#F0F9FF'; };
            row.onmouseleave = function () { row.style.background = 'transparent'; };
            row.onclick = function () {
              showItem(it, null, it.course);
              search.value = '';
              listBox.style.display = 'none';
            };
            listBox.appendChild(row);
          });
        }
        listBox.style.display = 'block';
      }
      search.addEventListener('input', drawList);
      search.addEventListener('focus', function () { if (search.value.trim()) drawList(); });

      const crs = readCourse();
      const m = matchDocCourse(map, crs);
      if (m) {
        showItem(m.item, m.exact ? '' : '🙀 сопоставила по близости — проверь курс', crs);
      } else {
        showItem(null, null, crs);
        if (crs) {
          status.style.display = ''; status.style.color = '#B45309';
          status.textContent = 'В карточке курс «' + crs + '» — в таблице не нашла, найди через поиск.';
        }
      }
    }).catch(function (e) {
      status.style.color = '#B45309';
      status.textContent = (e && e.message === 'NOAUTH')
        ? '🙀 Google не пустил. Открой таблицу курсов в соседней вкладке, войди в аккаунт и открой панель заново.'
        : '🙀 Не получилось прочитать таблицу (' + (e && e.message || 'ошибка') + ').';
    });
  }

  /* ==================== ВКЛАДКА «УРОК» ====================
     Ссылка на урок платформы по названию. Путь — как у логин-линка:
     поле АДМИНКА карточки → super_user / user на www.eduson.tv/admin →
     кабинет студента на academy-<slug>.eduson.tv/ru/users/<uid>/stats →
     учебный план курса (…/assignments/<N>) → уроки = <a href="/ru/courses/<id>">Название</a>.
     Ссылка на урок = https://<домен>/ru/courses/<id> (без токена — у кураторов есть доступ). */

  const EDU_ADMIN = 'https://www.eduson.tv';
  function superUserUrl2(id) { return EDU_ADMIN + '/admin/super_users/' + id + '?language=ru'; }
  const digits10 = function (s) { return String(s || '').replace(/\D/g, '').slice(-10); };

  function adminLinksInCard() {
    const set = [];
    document.querySelectorAll('.right_info_panels a[href*="eduson.tv/admin"], #info_panel_wrap a[href*="eduson.tv/admin"], .info_panel_nano a[href*="eduson.tv/admin"]')
      .forEach(function (a) { if (set.indexOf(a.href) === -1) set.push(a.href); });
    const v = adminLink();
    if (/^https?:\/\//.test(v) && set.indexOf(v) === -1) set.push(v);
    return set;
  }
  function adminUserSuperIds() {
    const users = [], supers = [];
    adminLinksInCard().forEach(function (h) {
      let m = h.match(/\/admin\/users\/(\d+)/); if (m && users.indexOf(m[1]) === -1) users.push(m[1]);
      m = h.match(/\/admin\/super_users\/(\d+)/); if (m && supers.indexOf(m[1]) === -1) supers.push(m[1]);
    });
    return { users: users, supers: supers };
  }
  function looksLikeAdminLogin(html) {
    const h = String(html || '');
    if (/Admin Zone|\/admin\/super_users|\/admin\/users\//i.test(h)) return false;
    return /name=["']user\[email\]|id=["']user_password|Sign in|Войти/i.test(h.slice(0, 2000));
  }
  // super_user HTML → uid обучающегося (по email/тел из карточки, иначе первая полная строка)
  function subUserUidFromSuper(html, email, phone) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let tbl = null;
    doc.querySelectorAll('table').forEach(function (t) {
      const head = ((t.querySelector('tr') || {}).textContent || '').toLowerCase();
      if (head.indexOf('email') !== -1 && head.indexOf('first name') !== -1) tbl = t;
    });
    if (!tbl) return '';
    const trs = [].slice.call(tbl.querySelectorAll('tr'));
    const heads = [].slice.call(trs[0].querySelectorAll('th,td')).map(function (x) { return x.textContent.trim().toLowerCase(); });
    const iE = heads.indexOf('email'), iP = heads.indexOf('phone');
    const wantE = String(email || '').toLowerCase().trim(), wantP = digits10(phone);
    const uidOf = function (tr) { const a = tr.querySelector('a[href*="/admin/users/"]'); const m = a && a.getAttribute('href').match(/\/admin\/users\/(\d+)/); return m ? m[1] : ''; };
    const rows = trs.slice(1);
    const hit = rows.find(function (tr) {
      const c = [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent.trim(); });
      return (wantE && iE >= 0 && (c[iE] || '').toLowerCase() === wantE) ||
             (wantP && iP >= 0 && digits10(c[iP]) === wantP);
    });
    if (hit && uidOf(hit)) return uidOf(hit);
    const any = rows.find(function (tr) { return uidOf(tr); });
    return any ? uidOf(any) : '';
  }

  // super_user HTML → ВСЕ суб-аккаунты [{uid,email,phone,company}] (у студента бывает несколько:
  // напр. основная программа + бонусное «Трудоустройство» — это РАЗНЫЕ аккаунты/кабинеты).
  function subUsersFromSuper(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let tbl = null;
    doc.querySelectorAll('table').forEach(function (t) {
      const head = ((t.querySelector('tr') || {}).textContent || '').toLowerCase();
      if (head.indexOf('email') !== -1 && head.indexOf('first name') !== -1) tbl = t;
    });
    if (!tbl) return [];
    const trs = [].slice.call(tbl.querySelectorAll('tr'));
    const heads = [].slice.call(trs[0].querySelectorAll('th,td')).map(function (x) { return x.textContent.trim().toLowerCase(); });
    const iE = heads.indexOf('email'), iP = heads.indexOf('phone'), iC = heads.indexOf('company');
    return trs.slice(1).map(function (tr) {
      const a = tr.querySelector('a[href*="/admin/users/"]');
      const m = a && a.getAttribute('href').match(/\/admin\/users\/(\d+)/);
      if (!m) return null;
      const c = [].slice.call(tr.querySelectorAll('td')).map(function (td) { return td.textContent.replace(/\s+/g, ' ').trim(); });
      return { uid: m[1], email: (c[iE] || '').toLowerCase(), phone: c[iP] || '', company: iC >= 0 ? (c[iC] || '') : '' };
    }).filter(Boolean);
  }

  // выбрать суб-аккаунт под поле «Курс» карточки (по колонке Company). '' если совпадение слабое.
  function subUidByCourse(subs, course) {
    const n = docNorm(course); if (!n || !subs.length) return '';
    const cw = n.split(' ').filter(function (w) { return w.length >= 3; });
    let best = '', bs = 0;
    subs.forEach(function (s) {
      const co = docNorm(s.company); if (!co) return;
      let sc;
      if (co === n || co.indexOf(n) !== -1 || n.indexOf(co) !== -1) sc = 99;
      else { const cow = co.split(' '); sc = cw.filter(function (w) { return cow.indexOf(w) !== -1; }).length; }
      if (sc > bs) { bs = sc; best = s.uid; }
    });
    return bs >= 2 ? best : '';
  }

  // Итоговый аккаунт обучающегося. Приоритет: суб-аккаунт под «Курс» карточки (через супер) →
  // прямая ссылка admin/users/ из карточки → email/тел → первый. Возвращает {uid, subs, course}.
  // (Прямая ссылка в карточке бывает на «не тот» суб-аккаунт — напр. на бонусное «Трудоустройство».)
  async function resolveStudentAccount() {
    const ids = adminUserSuperIds();
    if (!ids.users.length && !ids.supers.length) throw new Error('в карточке нет ссылки на админку — нажми магнит 🧲');
    const u = readUser();
    const course = readCourse();
    let subs = [];
    for (let i = 0; i < ids.supers.length && !subs.length; i++) {
      const sHtml = await gmText(superUserUrl2(ids.supers[i]));
      if (looksLikeAdminLogin(sHtml)) throw new Error('NOAUTH');
      subs = subUsersFromSuper(sHtml);
    }
    if (subs.length) {
      const byCourse = subUidByCourse(subs, course);
      if (byCourse) return { uid: byCourse, subs: subs, course: course };
      const byLink = subs.find(function (x) { return ids.users.indexOf(x.uid) !== -1; });
      if (byLink) return { uid: byLink.uid, subs: subs, course: course };
      const wE = String(u.email || '').toLowerCase().trim(), wP = digits10(u.phone);
      const byC = subs.find(function (x) { return (wE && x.email === wE) || (wP && digits10(x.phone) === wP); });
      if (byC) return { uid: byC.uid, subs: subs, course: course };
      return { uid: subs[0].uid, subs: subs, course: course };
    }
    if (ids.users.length) return { uid: ids.users[0], subs: [], course: course };
    throw new Error('не нашла обучающегося в супере');
  }

  // uid обучающегося в академии по конкретному suid: /admin/users/<uid> → кабинет → stats → план
  // под courseHint → [{id,name}] верхнеуровневых курсов. Кэш по uid (страница юзера ~1.3 МБ — тяжёлая).
  // «Пройдено N%» — из шапки страницы учебного плана (тот же способ, что в Возврат-мастере).
  const _planPct = {};
  function planPctFromHtml(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const v = doc.querySelector('.academy-plan-header .progress-scale__value, .academy-plan-header__progress-scale .progress-scale__value, .academy-plan-header__progress-scale');
    let m = v && (v.textContent || '').match(/(\d{1,3})\s*%/);
    if (!m) {
      const bar = doc.querySelector('.academy-plan-header .progress-scale__bar, .academy-plan-header__progress-scale .progress-scale__bar');
      const w = bar && (bar.getAttribute('style') || '').match(/width:\s*(\d{1,3})/);
      if (w) m = [null, w[1]];
    }
    if (!m) m = String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').match(/(\d{1,3})\s*%\s+\d+\s+курс/i);
    return m ? String(Math.min(100, Math.max(0, +m[1]))) : '';
  }
  function planPct(planUrl) {
    if (_planPct[planUrl] !== undefined) return Promise.resolve(_planPct[planUrl]);
    return gmText(planUrl).then(function (html) {
      if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
      return (_planPct[planUrl] = planPctFromHtml(html));
    });
  }
  const _acctLessons = {};
  async function accountLessons(uid, courseHint) {
    if (_acctLessons[uid]) return _acctLessons[uid];
    const cHtml = await gmText(EDU_ADMIN + '/admin/users/' + uid + '?language=ru');
    if (looksLikeAdminLogin(cHtml)) throw new Error('NOAUTH');
    const cabUrl = cabinetUrlFromUserCard(cHtml);
    if (!cabUrl) throw new Error('нет кабинета у этого аккаунта');
    const statsHtml = await gmText(cabUrl);
    if (looksLikeAdminLogin(statsHtml)) throw new Error('NOAUTH');
    const plans = plansFromStats(statsHtml, cabUrl);
    if (!plans.length) throw new Error('нет учебных планов');
    const pp = await openPlanWithFallback(plans, pickPlan(plans, courseHint));
    const picked = pp.picked;
    const res = {
      planName: picked.name, lessons: pp.lessons, plans: plans,
      domain: (cabUrl.match(/^https?:\/\/[^/]+/) || [''])[0], planKey: picked.url
    };
    _acctLessons[uid] = res;
    return res;
  }
  // admin/users/<uid> HTML → https://academy-*.eduson.tv/ru/users/<uid>/stats
  function cabinetUrlFromUserCard(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const a = doc.querySelector('a[href*=".eduson.tv/ru/users/"][href*="/stats"]')
          || doc.querySelector('a[href*=".eduson.tv/ru/users/"]')
          || doc.querySelector('a[href*="/ru/users/"][href*="/stats"]');
    const href = a && a.getAttribute('href');
    if (href && /^https?:\/\//.test(href)) {
      return href.indexOf('/stats') !== -1 ? href : href.replace(/\/?$/, '') + '/stats';
    }
    const m = String(html).match(/https?:\/\/(academy-[\w-]+\.eduson\.tv)\/ru\/users\/(\d+)/);
    if (m) return 'https://' + m[1] + '/ru/users/' + m[2] + '/stats';
    return '';
  }
  // страница /stats → [{name,url}] учебных планов
  function plansFromStats(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [];
    doc.querySelectorAll('a[href*="/assignments/"]').forEach(function (a) {
      const href = a.getAttribute('href') || '';
      if (!/\/ru\/users\/\d+\/assignments\/\d+/.test(href)) return;
      const name = (a.textContent || '').replace(/\s+/g, ' ').replace(/^курс:\s*/i, '').trim();
      let url; try { url = new URL(href, baseUrl).href; } catch (e) { url = href; }
      if (name && !out.some(function (x) { return x.url === url; })) out.push({ name: name, url: url });
    });
    return out;
  }
  // страница плана → [{id,name}] уроков (мини-курсов внутри программы)
  const LECT_BTN = /^(начать курс|продолжить(?: обучение)?|перейти|смотреть|открыть|назад к программе)$/i;
  const stripDur = function (s) {
    return String(s || '').replace(/\s+\d+\s*(мин(ут[аы]?)?|час[аов]*|ч|сек)\.?\s*$/i, '').trim();
  };
  // страница плана → верхнеуровневые уроки (мини-курсы). Вложенные лекции берём потом по клику.
  function lessonsFromPlan(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const byId = {};
    // Страница плана разбита на разделы <section class="content-with-nav__section"> с
    // заголовком <h2 class="content-with-nav__title">; нужно для батч-завершения раздела
    // целиком (вкладка «Прогресс 80» — Наталья: «иногда нужно подтянуть больше 50 уроков»).
    const sectionOf = {};
    doc.querySelectorAll('.content-with-nav__section').forEach(function (sec) {
      const h2 = sec.querySelector('.content-with-nav__title');
      const secName = h2 ? (h2.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (!secName) return;
      sec.querySelectorAll('a[href*="/ru/courses/"]').forEach(function (a) {
        const href = a.getAttribute('href') || '';
        if (/\/lectures\//.test(href)) return;
        const m = href.match(/\/ru\/courses\/(\d+)(?:[/?#]|$)/);
        if (m && !sectionOf[m[1]]) sectionOf[m[1]] = secName;
      });
    });
    doc.querySelectorAll('a[href*="/ru/courses/"]').forEach(function (a) {
      const href = a.getAttribute('href') || '';
      if (/\/lectures\//.test(href)) return;                       // это ссылка на вложенную лекцию
      const m = href.match(/\/ru\/courses\/(\d+)(?:[/?#]|$)/);
      if (!m) return;
      const name = stripDur((a.textContent || '').replace(/\s+/g, ' ').trim());
      if (!name || name.length < 3 || LECT_BTN.test(name)) return;
      if (!byId[m[1]] || byId[m[1]].length < name.length) byId[m[1]] = name;
    });
    return Object.keys(byId).map(function (id) { return { id: id, name: byId[id], section: sectionOf[id] || '' }; });
  }
  // страница урока /ru/courses/<id> → вложенные лекции [{path,name}]
  function lecturesFromCourse(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const byPath = {};
    doc.querySelectorAll('a[href*="/lectures/"]').forEach(function (a) {
      const m = (a.getAttribute('href') || '').match(/(\/ru\/courses\/\d+\/lectures\/\d+)/);
      if (!m) return;
      const name = stripDur((a.textContent || '').replace(/\s+/g, ' ').trim());
      if (!name || name.length < 3 || LECT_BTN.test(name)) return;
      if (!byPath[m[1]] || byPath[m[1]].length < name.length) byPath[m[1]] = name;
    });
    return Object.keys(byPath).map(function (p) { return { path: p, name: byPath[p] }; });
  }
  let _lectCache = {};
  function fetchCourseLectures(domain, courseId) {
    if (_lectCache[courseId]) return Promise.resolve(_lectCache[courseId]);
    return gmText(domain + '/ru/courses/' + courseId).then(function (html) {
      const arr = lecturesFromCourse(html);
      _lectCache[courseId] = arr;
      return arr;
    });
  }
  function pickPlan(plans, course) {
    const n = docNorm(course);
    if (!n) return null;
    const exact = plans.find(function (p) { return docNorm(p.name) === n; });
    if (exact) return exact;
    const words = n.split(' ').filter(function (w) { return w.length >= 4; });
    let best = null, bs = 0;
    plans.forEach(function (p) {
      const hay = docNorm(p.name);
      const s = words.filter(function (w) { return hay.indexOf(w) !== -1; }).length;
      if (s > bs) { bs = s; best = p; }
    });
    if (best && (bs >= 2 || (bs >= 1 && words.length === 1))) return best;
    return null;
  }

  // Открыть учебный план: сначала выбранный по «Курсу» карточки, иначе основной.
  // Если план не открылся (платформа отдаёт 500 — так бывает у плана «Дополнительные курсы»,
  // кейс 402-538613) или в нём нет уроков — пробуем следующий, а не падаем.
  async function openPlanWithFallback(plans, preferred) {
    const extra = function (p) { return /дополнительн/i.test(p.name) ? 1 : 0; };
    const order = plans.slice().sort(function (a, b) { return extra(a) - extra(b); });
    if (preferred) { order.splice(order.indexOf(preferred), 1); order.unshift(preferred); }
    let lastErr = null;
    for (let i = 0; i < order.length; i++) {
      let html;
      try { html = await gmText(order[i].url); } catch (e) { lastErr = e; continue; }
      if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
      const lessons = lessonsFromPlan(html);
      if (!lessons.length) continue;
      _planPct[order[i].url] = planPctFromHtml(html);
      let note = '';
      if (order[i] !== preferred && plans.length > 1) {
        note = preferred ? 'план «' + preferred.name + '» не открылся на платформе — взяла «' + order[i].name + '»'
                         : 'курс из карточки не совпал — взяла «' + order[i].name + '»';
      }
      return { picked: order[i], lessons: lessons, note: note };
    }
    if (lastErr) throw lastErr;
    throw new Error('в учебном плане не нашла уроков');
  }

  let lessonCache = null; // { caseId, domain, lessons:[{id,name}], planName, plans, note, planKey, deep, deepDone }
  const _lessonCaseId = function () { return (location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || ''; };
  async function loadLessons() {
    const cid = _lessonCaseId();
    if (lessonCache && lessonCache.caseId === cid) return lessonCache;
    const ids = adminUserSuperIds();
    if (!ids.users.length && !ids.supers.length) throw new Error('в карточке нет ссылки на админку — нажми сначала магнит 🧲');

    // аккаунт под поле «Курс» карточки (супер важнее прямой ссылки — она бывает на бонусный аккаунт)
    let acct = null;
    try { acct = await resolveStudentAccount(); } catch (e) { if (e && e.message === 'NOAUTH') throw e; }
    let userIds = acct ? [acct.uid] : ids.users.slice();
    if (!userIds.length) throw new Error('не нашла обучающегося в супере');

    let cabUrl = '';
    for (let j = 0; j < userIds.length && !cabUrl; j++) {
      const cHtml = await gmText(EDU_ADMIN + '/admin/users/' + userIds[j] + '?language=ru');
      if (looksLikeAdminLogin(cHtml)) throw new Error('NOAUTH');
      cabUrl = cabinetUrlFromUserCard(cHtml);
    }
    if (!cabUrl) throw new Error('не нашла кабинет студента на платформе');
    const domain = (cabUrl.match(/^https?:\/\/[^/]+/) || [''])[0];

    const statsHtml = await gmText(cabUrl);
    if (looksLikeAdminLogin(statsHtml)) throw new Error('NOAUTH');
    const plans = plansFromStats(statsHtml, cabUrl);
    if (!plans.length) throw new Error('у студента нет учебных планов в кабинете');

    const pp = await openPlanWithFallback(plans, pickPlan(plans, readCourse()));
    const picked = pp.picked, lessons = pp.lessons, note = pp.note;

    // Кэш вложенных лекций по этому плану в GM (уроки курса меняются редко; TTL 14 дней) —
    // чтобы «Никита» на второй раз находился сразу.
    let deep = [], deepDone = {};
    try {
      const gc = JSON.parse(GM_getValue('curator_lessons_' + picked.url) || 'null');
      if (gc && Date.now() - gc.ts < 14 * 864e5 && Array.isArray(gc.deep)) {
        deep = gc.deep; deepDone = gc.deepDone || {};
      }
    } catch (e) { /* нет кэша */ }

    lessonCache = {
      caseId: cid, domain: domain, lessons: lessons, planName: picked.name, plans: plans, note: note,
      planKey: picked.url, deep: deep, deepDone: deepDone,
      uid: userIds[0], subs: (acct && acct.subs) || []
    };
    return lessonCache;
  }

  /* ---------- ряд под-вкладок внутри вкладки панели (общий для «Курсы» и «Прогресс») ----------
     defs = [[подпись, функция-отрисовка, ключ], …]; current — ключ открытой; onPick(ключ) — запомнить выбор. */
  function renderSubTabs(body, defs, current, onPick) {
    const bar = elt('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:9px;');
    const inner = elt('div', '');
    const tCss = 'flex:1 1 auto;text-align:center;cursor:pointer;font-weight:800;font-size:10.5px;padding:6px 8px;border-radius:8px;border:1.5px solid ' + ACC_BD + ';color:' + ACC + ';white-space:nowrap;';
    const btns = defs.map(function (d) {
      const b = elt('div', tCss, d[0]);
      b.onclick = function () {
        btns.forEach(function (x) { x.style.background = '#fff'; x.style.color = ACC; });
        b.style.background = ACC; b.style.color = '#fff';
        onPick(d[2]);
        inner.innerHTML = '';
        d[1](inner);
      };
      return b;
    });
    btns.forEach(function (b) { bar.appendChild(b); });
    body.appendChild(bar);
    body.appendChild(inner);
    const idx = defs.findIndex(function (d) { return d[2] === current; });
    btns[idx < 0 ? 0 : idx].onclick();
  }

  /* ==================== ВКЛАДКА «КУРСЫ» — под-вкладки: Урок | Добавить курс | Подбор 1+1/Замена | Новый аккаунт ==================== */
  var _coursesSub = 'lesson';
  function renderCourses(body) {
    renderSubTabs(body, [['Урок', renderLesson, 'lesson'], ['Добавить курс', renderAddCourse, 'add'], ['Подбор 1+1/Замена', renderPickCourse, 'pick'], ['Новый аккаунт', renderNewAccount, 'newacc']],
      _coursesSub, function (k) { _coursesSub = k; });
  }

  /* ==================== ВКЛАДКА «ПРОГРЕСС» — под-вкладки: Прогресс 80 | ПрогрессБлок ==================== */
  var _progressSub = 'progress';
  function renderProgressTab(body) {
    renderSubTabs(body, [['Прогресс 80', renderProgress80, 'progress'], ['ПрогрессБлок', renderProgressBlock, 'block']],
      _progressSub, function (k) { _progressSub = k; });
  }

  /* ==================== вкладка «ДЗ»: домашние задания студента ====================
     Источник — страница «Проверка домашних заданий» академии (общий список всех попыток).
     Весит ~50 МБ и грузится 1–3 минуты (на сервере бывают 500/502 — пробуем ещё раз), а поиск на ней
     работает уже в браузере: весь список приходит внутри страницы (тег <homework-attempts
     :homework_attempts="[…]">, HTML-экранированный JSON), отдельного запроса «по одной почте» нет.
     Поэтому грузим список ОДИН раз, вынимаем из него короткие строки (≈3 МБ) и держим в памяти
     расширения до HW_STALE_MS; дальше поиск по почте — мгновенный. Только чтение (GET). */
  const HW_HOST = 'https://academy-business-smm.eduson.tv';
  const HW_LIST = HW_HOST + '/ru/dashboard/homework_attempts';
  const HW_KEY = 'hp_hw_cache';
  const HW_LOCK = 'hp_hw_lock';
  const HW_STALE_MS = 6 * 3600 * 1000;
  let _hwMem = null, _hwLoading = null;
  const HW_DEMO = /демо|саммари/i;   // «демо», «демоверсия», «Саммари 28 книг…» — такие курсы в ДЗ не показываем
  const HW_COLORS = {
    sent: ['#92400E', '#FEF3C7'], checking: ['#075985', '#E0F2FE'],
    in_crosscheck: ['#5B21B6', '#EDE9FE'], recheck: ['#5B21B6', '#EDE9FE'],
    success_done: ['#166534', '#DCFCE7'], failed_done: ['#991B1B', '#FEE2E2'], archived: ['#4B5563', '#F3F4F6']
  };

  function hwCacheGet() {
    if (_hwMem) return _hwMem;
    try {
      const raw = GM_getValue(HW_KEY);
      if (raw) { _hwMem = typeof raw === 'string' ? JSON.parse(raw) : raw; }
      if (_hwMem && (!_hwMem.co || !_hwMem.ti)) _hwMem = null;   // кэш старого формата — загрузим заново
    } catch (e) { _hwMem = null; }
    return _hwMem;
  }

  function hwFetchPage() {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET', url: HW_LIST, timeout: 420000, headers: { 'Accept': 'text/html' },
        onload: function (res) {
          const t = res.responseText || '';
          if (res.status === 200 && t.indexOf('<homework-attempts') !== -1) return resolve(t);
          if (/Вход в Академию|name="user\[password\]"|users\/sign_in/.test(t.slice(0, 200000)) && t.length < 400000) return reject(new Error('NOAUTH'));
          reject(new Error('RETRY:' + res.status));
        },
        onerror: function () { reject(new Error('RETRY:сеть')); },
        ontimeout: function () { reject(new Error('RETRY:долго')); }
      });
    });
  }

  // страница → короткие строки, сгруппированные по почте
  function hwParse(html) {
    const lt = html.indexOf('<homework-attempts');
    const k = ':homework_attempts="';
    const a = lt === -1 ? -1 : html.indexOf(k, lt);
    if (a === -1) throw new Error('на странице нет списка попыток');
    const s = a + k.length, e = html.indexOf('"', s);
    let r = html.slice(s, e);
    r = r.split('&quot;').join('"').split('&#39;').join("'").split('&lt;').join('<').split('&gt;').join('>').split('&amp;').join('&');
    const arr = JSON.parse(r);
    r = null;
    const by = {}, co = {}, ti = {};
    let n = 0;
    arr.forEach(function (x) {
      const em = String((x.user && x.user.email) || '').toLowerCase().trim();
      if (!em) return;
      const hw = x.homework || {}, lec = hw.lecture || {};
      // «компания» = программа/курс; по ней видно, на каких курсах вообще есть ДЗ и какие задания
      const cname = (x.user.company && x.user.company.name) || '';
      if (cname) {
        const o = co[cname] || (co[cname] = { n: 0, hw: {} });
        const title = (lec.course && lec.course.name) || lec.name || ('ДЗ №' + x.homework_id);
        o.n++; o.hw[title] = (o.hw[title] || 0) + 1;
      }
      // все названия заданий по всей академии (для точной сверки с уроками плана конкретного курса)
      const tAll = (lec.course && lec.course.name) || lec.name;
      if (tAll) ti[tAll] = (ti[tAll] || 0) + 1;
      const ans = typeof x.answer === 'string' && /^https?:\/\//i.test(x.answer.trim()) ? x.answer.trim().slice(0, 300) : '';
      (by[em] = by[em] || []).push({
        i: x.id, s: x.status, x: (x.status_with_translate && x.status_with_translate.text) || x.status,
        k: x.attempt_type === 'rework' ? 'r' : 'f',
        h: lec.name || '', c: (lec.course && lec.course.name) || '',
        o: (x.user.company && x.user.company.name) || '',
        d: x.created_at || '', u: x.updated_at || '',
        r: (x.reviewer && x.reviewer.email) || '', a: ans
      });
      n++;
    });
    return { t: Date.now(), n: n, by: by, co: co, ti: ti };
  }

  // Грузит и сохраняет список. Одновременно только одна загрузка (и в других вкладках OmniDesk — по метке времени).
  function hwRefresh(onTick) {
    if (_hwLoading) return _hwLoading;
    _hwLoading = (async function () {
      try {
        const lock = +GM_getValue(HW_LOCK, 0) || 0;
        if (Date.now() - lock < 8 * 60 * 1000) {
          // уже грузит другая вкладка — ждём, когда появятся свежие данные
          const t0 = Date.now(), had = (hwCacheGet() || {}).t || 0;
          while (Date.now() - t0 < 8 * 60 * 1000) {
            await new Promise(function (r) { setTimeout(r, 4000); });
            _hwMem = null;
            const c = hwCacheGet();
            if (c && c.t > had) return c;
            if (!(+GM_getValue(HW_LOCK, 0))) break;
            if (onTick) onTick('идёт загрузка в другой вкладке…');
          }
        }
        GM_setValue(HW_LOCK, Date.now());
        let html = null, lastErr = null;
        for (let attempt = 1; attempt <= 3 && !html; attempt++) {
          try {
            if (onTick) onTick(attempt === 1 ? 'загружаю список…' : 'сервер ответил ошибкой, пробую ещё раз (' + attempt + ' из 3)…');
            html = await hwFetchPage();
          } catch (e) {
            lastErr = e;
            if (e && e.message === 'NOAUTH') break;
            await new Promise(function (r) { setTimeout(r, 5000); });
          }
        }
        if (!html) {
          if (lastErr && lastErr.message === 'NOAUTH') throw new Error('Нужно войти в академию: открой academy-business-smm.eduson.tv в этом браузере и войди');
          throw new Error('сервер академии не отдал список (' + ((lastErr && lastErr.message) || '').replace('RETRY:', '') + '). Попробуй позже');
        }
        if (onTick) onTick('разбираю список…');
        await new Promise(function (r) { setTimeout(r, 50); });
        const cache = hwParse(html);
        html = null;
        _hwMem = cache;
        GM_setValue(HW_KEY, JSON.stringify(cache));
        return cache;
      } finally {
        try { GM_setValue(HW_LOCK, 0); } catch (e) {}
        _hwLoading = null;
      }
    })();
    return _hwLoading;
  }

  function hwFmtDate(iso, withTime) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + (withTime ? ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) : '');
  }

  // Какие «компании» списка ДЗ подходят под название курса (то же сопоставление, что у суб-аккаунтов)
  function hwMatchCompanies(c, course) {
    const n = docNorm(course);
    if (!n || !c || !c.co) return [];
    const cw = n.split(' ').filter(function (w) { return w.length >= 3; });
    const hit = [];
    Object.keys(c.co).forEach(function (name) {
      const co = docNorm(name); if (!co) return;
      let sc;
      if (co === n || co.indexOf(n) !== -1 || n.indexOf(co) !== -1) sc = 99;
      else {
        // строго: почти все слова обоих названий должны совпасть (общие «для», «бизнеса» курсы не роднят)
        const cow = co.split(' ').filter(function (w) { return w.length >= 3; });
        const common = cw.filter(function (w) { return cow.indexOf(w) !== -1; }).length;
        sc = (common >= 2 && common / Math.max(cw.length, cow.length) >= 0.85) ? common : 0;
      }
      if (sc >= 2) hit.push({ name: name, sc: sc });
    });
    if (!hit.length) return [];
    const best = Math.max.apply(null, hit.map(function (h) { return h.sc; }));
    return hit.filter(function (h) { return h.sc === best; }).map(function (h) { return h.name; }).slice(0, 6);
  }

  function renderHw(body) {
    const note = 'font-size:11px;font-weight:700;color:#6B7280;line-height:1.5;';
    const chipCss = function (on, dim) {
      return 'cursor:pointer;font-weight:800;font-size:10.5px;padding:4px 9px;border-radius:999px;border:1.5px solid ' + (on ? ACC : ACC_BD) +
        ';background:' + (on ? ACC : '#fff') + ';color:' + (on ? '#fff' : (dim ? '#9CA3AF' : ACC)) + ';';
    };
    const chipsBox = elt('div', 'display:flex;flex-wrap:wrap;gap:5px;margin-bottom:7px;');
    const bar = elt('div', 'display:flex;align-items:center;gap:6px;margin-bottom:8px;');
    const inp = elt('input', inputCss + 'flex:1 1 auto;width:auto;');
    inp.placeholder = 'почта студента на курсе';
    const goBtn = elt('div', 'flex:0 0 auto;cursor:pointer;font-weight:800;font-size:11.5px;padding:7px 11px;border-radius:9px;background:' + ACC + ';color:#fff;', 'Найти');
    bar.appendChild(inp); bar.appendChild(goBtn);
    const info = elt('div', note + 'margin-bottom:8px;');
    const res = elt('div', '');
    const coBox = elt('div', 'margin-top:10px;border-top:1px solid #E5E7EB;padding-top:8px;');
    // порядок: строка про список → поиск по почте → курсы (кнопки) → результат → «Есть ли ДЗ на курсе»
    body.appendChild(info);
    body.appendChild(bar);
    body.appendChild(chipsBox);
    body.appendChild(res);
    body.appendChild(coBox);

    const alive = function () { return document.body.contains(body); };
    const showErr = function (msg) {
      res.innerHTML = '';
      res.appendChild(elt('div', 'padding:9px 11px;border-radius:10px;background:#FEF2F2;color:#991B1B;font-weight:700;font-size:12px;line-height:1.5;', '😿 ' + msg));
    };

    // кандидаты-почты: аккаунты студента (по курсам) + почта из карточки OmniDesk
    let cands = [];          // [{email, label, main}]
    let sel = [];            // какие почты показываем сейчас
    let courseNames = [];    // названия курсов студента (для блока «ДЗ на курсе»)
    const addCand = function (email, label, main, card, uid) {
      email = String(email || '').toLowerCase().trim();
      if (!email || email.indexOf('@') === -1) return;
      const ex = cands.find(function (x) { return x.email === email; });
      if (ex) { if (main) ex.main = true; if (uid && !ex.uid) ex.uid = uid; return; }
      cands.push({ email: email, label: label || '', main: !!main, card: !!card, uid: uid || '' });
    };

    // маленький круглый значок: клик раскрывает / сворачивает спрятанный блок target
    const mkIcon = function (sym, tip, target) {
      const b = elt('span', 'cursor:pointer;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:1.5px solid ' + ACC_BD + ';background:#fff;color:' + ACC + ';font-weight:800;font-size:10.5px;line-height:1;user-select:none;', sym);
      b.title = tip;
      b.onclick = function (e) {
        e.stopPropagation();
        const open = target.style.display === 'none';
        target.style.display = open ? 'block' : 'none';
        b.style.background = open ? ACC : '#fff';
        b.style.color = open ? '#fff' : ACC;
      };
      return b;
    };

    // выбор почт: sel — какие почты показываем, courseNames — курсы этих почт (для блока «Есть ли ДЗ на курсе»)
    let baseCourses = [];
    const pickSel = function (emails) {
      sel = emails;
      const labs = [];
      emails.forEach(function (em) {
        const k = cands.find(function (x) { return x.email === em; });
        if (k && k.label && labs.indexOf(k.label) === -1) labs.push(k.label);
      });
      courseNames = labs.length ? labs : baseCourses.slice();
      if (emails.length === 1) inp.value = emails[0];
    };

    function drawChips() {
      chipsBox.innerHTML = '';
      // кнопки — только курсы студента (по аккаунтам); «почта из карточки» и «все почты» не показываем
      const shownC = cands.filter(function (x) { return x.label; });
      if (shownC.length < 2) return;
      const c = hwCacheGet();
      shownC.forEach(function (x) {
        const cnt = c ? (c.by[x.email] || []).length : null;
        const on = sel.length === 1 && sel[0] === x.email;
        const b = elt('div', chipCss(on, cnt === 0), x.label);
        b.title = x.email + ' — ' + x.label;
        b.onclick = function () { pickSel([x.email]); draw(); };
        chipsBox.appendChild(b);
      });
    }

    function drawCourses() {
      coBox.innerHTML = '';
      const c = hwCacheGet();
      if (!c || !c.co) return;
      coBox.appendChild(elt('div', 'font-weight:800;font-size:11.5px;color:#111827;margin-bottom:5px;', 'Есть ли ДЗ на курсе'));
      // строка-ответ «Да / Нет»; список заданий (☰) или пояснение (?) спрятаны под значком.
      // Сначала серая «…», ответ ставится через set(задания, пояснение_для_«Нет»).
      const verdictRow = function (title) {
        const row = elt('div', 'border:1px solid #E5E7EB;border-radius:10px;padding:6px 9px;margin-bottom:5px;');
        const head = elt('div', 'display:flex;gap:7px;align-items:center;font-weight:800;font-size:12px;color:#111827;');
        const plate = elt('span', 'flex:0 0 auto;min-width:30px;text-align:center;padding:1px 9px;border-radius:999px;font-size:11px;color:#4B5563;background:#F3F4F6;', '…');
        head.appendChild(plate);
        head.appendChild(elt('span', 'flex:1 1 auto;min-width:0;line-height:1.35;', title));
        const slot = elt('span', 'flex:0 0 auto;display:inline-flex;');
        head.appendChild(slot);
        const detail = elt('div', 'display:none;margin-top:5px;');
        row.appendChild(head); row.appendChild(detail);
        const set = function (tasks, noText) {
          const yes = tasks.length > 0;
          plate.textContent = yes ? 'Да' : 'Нет';
          plate.style.color = yes ? '#166534' : '#991B1B';
          plate.style.background = yes ? '#DCFCE7' : '#FEE2E2';
          detail.innerHTML = ''; slot.innerHTML = ''; detail.style.display = 'none';
          if (yes) {
            tasks.forEach(function (t) { detail.appendChild(elt('div', note + 'padding:1px 0;', '• ' + t)); });
            slot.appendChild(mkIcon('☰', 'список заданий', detail));
          } else {
            detail.appendChild(elt('div', note, noText || 'Среди ДЗ, которые студенты уже сдавали, по этому курсу ничего не нашлось — либо заданий на курсе нет, либо их ещё никто не сдавал.'));
            slot.appendChild(mkIcon('?', 'пояснение', detail));
          }
        };
        return { el: row, set: set };
      };
      // «шум»: одиночные чужие попытки в «компании» (аккаунт курса мог сдать задание с другого курса) — отбрасываем
      const companyTasks = function (names) {
        const seenT = {}, list = [];
        names.forEach(function (nm) {
          const o = c.co[nm]; if (!o) return;
          const mn = 2;   // одиночная попытка (1) — случайный «чужой» след
          Object.keys(o.hw).sort(function (a, b) { return o.hw[b] - o.hw[a]; }).forEach(function (t) {
            if (o.hw[t] >= mn && !seenT[t]) { seenT[t] = 1; list.push(t); }
          });
        });
        return list;
      };
      // курс студента: задания «компании» (= курс аккаунта) из списка проверки ДЗ, без одиночных случайных попыток.
      // По учебному плану не сверяем: часть ДЗ спрятана внутри уроков и в плане может не значиться.
      const courseVerdict = function (cn) {
        const v = verdictRow(cn);
        v.set(companyTasks(hwMatchCompanies(c, cn)));
        return v.el;
      };
      const seen = {};
      courseNames.forEach(function (cn) {
        if (seen[cn] || HW_DEMO.test(cn)) return; seen[cn] = 1;
        coBox.appendChild(courseVerdict(cn));
      });
    }

    function draw() {
      const c = hwCacheGet();
      res.innerHTML = '';
      info.innerHTML = '';
      if (!c) return;
      info.appendChild(document.createTextNode('Список ДЗ на ' + hwFmtDate(new Date(c.t).toISOString(), true) + ' · '));
      const rf = elt('span', 'cursor:pointer;color:' + ACC + ';text-decoration:underline;', 'обновить (1–3 мин)');
      rf.onclick = function () { start(true); };
      info.appendChild(rf);
      drawChips();
      drawCourses();
      if (!sel.length) { res.appendChild(elt('div', note, 'Введи почту студента на курсе.')); return; }
      const multi = sel.length > 1;
      let rows = [];
      sel.forEach(function (em) { (c.by[em] || []).forEach(function (r) { rows.push(Object.assign({ e: em }, r)); }); });
      rows.sort(function (a, b) { return a.d < b.d ? 1 : -1; });
      if (!rows.length) {
        const emptyBox = elt('div', 'padding:9px 11px;border-radius:10px;background:#F9FAFB;border:1px solid #E5E7EB;');
        const line = elt('div', 'display:flex;gap:7px;align-items:flex-start;');
        line.appendChild(elt('span', note + 'flex:1 1 auto;min-width:0;', '🐾 По ' + (multi ? 'этим почтам' : 'почте «' + sel[0] + '»') + ' попыток ДЗ нет.'));
        const why = elt('div', note + 'display:none;margin-top:5px;',
          'Либо студент ещё ничего не сдавал, либо ДЗ сдано после загрузки списка — нажми «обновить».' +
          (cands.length > 1 && !multi ? ' Попробуй другую почту выше.' : ''));
        line.appendChild(mkIcon('?', 'пояснение', why));
        emptyBox.appendChild(line); emptyBox.appendChild(why);
        res.appendChild(emptyBox);
        return;
      }
      const cnt = {};
      rows.forEach(function (r) { cnt[r.x] = (cnt[r.x] || 0) + 1; });
      const sum = elt('div', 'display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;');
      Object.keys(cnt).forEach(function (x) {
        const st = rows.find(function (r) { return r.x === x; }).s;
        const col = HW_COLORS[st] || ['#4B5563', '#F3F4F6'];
        sum.appendChild(elt('span', 'font-weight:800;font-size:10.5px;padding:3px 8px;border-radius:999px;color:' + col[0] + ';background:' + col[1] + ';', x));
      });
      // сводка статусов («Успешно выполнено / Не выполнено») убрана — кнопки были неактивными
      const LIM = 25;
      const drawRow = function (r) {
        const col = HW_COLORS[r.s] || ['#4B5563', '#F3F4F6'];
        const card = elt('div', 'border:1px solid #E5E7EB;border-radius:12px;padding:8px 10px;margin-bottom:6px;');
        const top = elt('div', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;');
        top.appendChild(elt('span', 'font-weight:800;font-size:10.5px;padding:2px 8px;border-radius:999px;color:' + col[0] + ';background:' + col[1] + ';', r.x));
        if (r.k === 'r') top.appendChild(elt('span', 'font-weight:800;font-size:10.5px;padding:2px 8px;border-radius:999px;color:#9A3412;background:#FFEDD5;', 'доработка'));
        top.appendChild(elt('span', note + 'margin-left:auto;', 'сдано ' + hwFmtDate(r.d, true)));
        card.appendChild(top);
        card.appendChild(elt('div', 'font-weight:800;font-size:12.5px;color:#111827;margin-top:5px;line-height:1.35;', r.c || r.h || 'ДЗ №' + r.i));
        // подробности (описание, курс, почта, кто проверяет) спрятаны под значком «?»
        const det = elt('div', 'display:none;margin-top:6px;');
        const sub = [r.h && r.c ? r.h : '', r.o, multi ? r.e : ''].filter(Boolean).join(' · ');
        if (sub) det.appendChild(elt('div', note, sub));
        const meta = [];
        if ((r.s === 'sent' || r.s === 'checking' || r.s === 'in_crosscheck' || r.s === 'recheck') && r.d) {
          const days = Math.floor((Date.now() - new Date(r.d).getTime()) / 864e5);
          meta.push('ждёт проверки ' + days + ' дн.');
        } else if (r.u && r.s !== 'sent') meta.push('обновлено ' + hwFmtDate(r.u, false));
        meta.push(r.r ? 'проверяет: ' + r.r : 'проверяющий не назначен');
        det.appendChild(elt('div', note, meta.join(' · ')));
        const acts = elt('div', 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px;');
        const mkAct = function (label, fn) {
          const b = elt('div', 'cursor:pointer;font-weight:800;font-size:11px;padding:4px 9px;border-radius:8px;border:1.5px solid ' + ACC_BD + ';color:' + ACC + ';', label);
          b.onclick = fn;
          acts.appendChild(b);
        };
        const url = HW_HOST + '/ru/dashboard/homework_attempts/' + r.i;
        mkAct('Открыть ДЗ', function () { window.open(url, '_blank', 'noopener'); });
        mkAct('Копировать ссылку', function () { copyText(url); toast('😻 Ссылка на ДЗ скопирована'); });
        if (r.a) mkAct('Работа студента', function () { window.open(r.a, '_blank', 'noopener'); });
        const qi = mkIcon('?', 'подробности', det);
        qi.style.marginLeft = 'auto';
        acts.appendChild(qi);
        card.appendChild(acts);
        card.appendChild(det);
        res.appendChild(card);
      };
      rows.slice(0, LIM).forEach(drawRow);
      if (rows.length > LIM) {
        const more = elt('div', 'cursor:pointer;text-align:center;font-weight:800;font-size:11.5px;color:' + ACC + ';padding:6px;', 'Показать ещё ' + (rows.length - LIM));
        more.onclick = function () { more.remove(); rows.slice(LIM).forEach(drawRow); };
        res.appendChild(more);
      }
    }

    let timer = null;
    function start(force) {
      const c = hwCacheGet();
      if (!force && c && Date.now() - c.t < HW_STALE_MS) { draw(); return; }
      if (c) draw();
      const t0 = Date.now();
      const box = elt('div', 'padding:9px 11px;border-radius:10px;background:#F0F9FF;border:1px solid ' + ACC_BD + ';' + note + 'margin-bottom:8px;');
      info.innerHTML = '';
      info.appendChild(box);
      let step = 'загружаю список…';
      const paint = function () {
        const s = Math.floor((Date.now() - t0) / 1000);
        box.textContent = '🐾 ' + step + ' ' + Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60) +
          '. Список большой (1–3 минуты), можно спокойно работать дальше — загрузка идёт сама.';
      };
      paint();
      clearInterval(timer);
      timer = setInterval(function () { if (!alive()) { clearInterval(timer); return; } paint(); }, 1000);
      hwRefresh(function (m) { step = m; }).then(function () {
        clearInterval(timer);
        if (alive()) draw();
      }).catch(function (e) {
        clearInterval(timer);
        if (alive()) { info.innerHTML = ''; showErr(e && e.message ? e.message : 'не получилось загрузить список'); }
      });
    }

    goBtn.onclick = function () {
      const v = inp.value.toLowerCase().trim();
      if (v) pickSel([v]);
      const c = hwCacheGet();
      if (c) draw(); else start(false);
    };
    inp.onkeydown = function (e) { if (e.key === 'Enter') goBtn.onclick(); };

    // Почты студента: ВСЕ аккаунты суперюзера (у каждого курса своя почта) + почта из карточки Omni.
    // По умолчанию — почта аккаунта под курс обращения.
    (async function () {
      let mainEm = '';
      try { const cn = readCourse(); if (cn) courseNames.push(cn); } catch (e) {}
      try {
        const a = await resolveStudentAccount();
        (a.subs || []).forEach(function (x) {
          const isMain = x.uid === a.uid;
          addCand(x.email, x.company || '', isMain, false, x.uid);
          if (isMain) mainEm = x.email;
        });
        const mainSub = (a.subs || []).find(function (x) { return x.uid === a.uid; });
        if (mainSub && mainSub.company) { courseNames = [mainSub.company]; }
      } catch (e) { /* ниже запасной вариант */ }
      try { String(readUser().email || '').split(/[,;\s]+/).forEach(function (e2) { addCand(e2, '', false, true); }); } catch (e) {}
      // курсы «демо» / «демоверсия» не показываем (если других нет — оставляем, чтобы не остаться без выбора)
      const real = cands.filter(function (x) { return !HW_DEMO.test(x.label); });
      if (real.length && real.length < cands.length) {
        cands = real;
        if (!cands.some(function (x) { return x.email === mainEm; })) mainEm = '';
      }
      cands.sort(function (x, y) { return (y.main ? 1 : 0) - (x.main ? 1 : 0); });
      if (!mainEm && cands.length) mainEm = cands[0].email;
      courseNames = courseNames.filter(function (n) { return !HW_DEMO.test(n); });
      baseCourses = courseNames.slice();
      if (alive() && mainEm) pickSel([mainEm]);
      if (alive()) { drawChips(); start(false); }
    })();
  }

  // Фоновый прогрев списка ДЗ: Наталье не нужно заранее открывать вкладку «ДЗ». Через ~20 с после
  // загрузки OmniDesk (и потом не чаще раза в 30 мин) смотрим кэш; если он старше HW_STALE_MS — тихо
  // загружаем заново. Одновременно грузит только одна вкладка (hp_hw_lock); при ошибке молчим.
  let _hwWarmAt = 0;
  function warmHomework() {
    if (document.hidden) return;
    const now = Date.now();
    if (!_hwWarmAt) { _hwWarmAt = now + 20000; return; }
    if (now < _hwWarmAt) return;
    _hwWarmAt = now + 30 * 60 * 1000;
    const c = hwCacheGet();
    if (c && now - c.t < HW_STALE_MS) return;
    hwRefresh().catch(function () {});
  }

  /* ---------- под-вкладка «Подбор курса» (акция 1+1) ----------
     Студент просит «подключите мне курс X»: сверяем цену курса с бюджетом из амо.
     Цены и список курсов — публичный каталог сайта assets.eduson.academy/prices_api/catalogue.json
     (course_name, product_url, price_from = итог со скидкой, price_per_month_from × installment_period_months).
     ТАРИФЫ отдельного курса (Начальный/Продвинутый/Мастер) каталог сайта не даёт — только 1-2 цены на
     ссылку. Пробовали брать их из внутренней Notion-таблицы (путала — сопоставление съезжало) и напрямую
     со страницы курса (тоже не вышло: реальные цифры тарифов считает JS сайта в браузере студента при
     открытии, в самом HTML на всех тарифах лежит одна и та же заглушка — тихий фоновый запрос её и
     получает, то есть одинаковые неверные цифры). Раз надёжно посчитать нельзя — просто даём кнопку
     на реальную страницу тарифов, без гадания.
     Бюджет — выигранные сделки амо с бюджетом > 0 (галочками выбираем, какие складывать:
     доплаты / два курса сразу). */
  const CATALOGUE_URL = 'https://assets.eduson.academy/prices_api/catalogue.json';
  let _catalogCache = null;
  async function loadCatalogue() {
    if (_catalogCache) return _catalogCache;
    const txt = await gmText(CATALOGUE_URL + '?_cb=' + Date.now());
    let j;
    try { j = JSON.parse(txt); } catch (e) { throw new Error('каталог цен не разобрался'); }
    const list = ((j && j.courses) || []).filter(function (c) { return c && c.course_name && +c.price_from > 0; });
    if (!list.length) throw new Error('каталог цен пустой');
    _catalogCache = list;
    return list;
  }

  // Тарифы отдельного курса (Начальный/Продвинутый/Мастер и т.п.): каталог CATALOGUE_URL их не
  // разделяет (1-2 цены на ссылку). Наталья нашла источник — страница «Подарок 1+1»
  // (gift.eduson.workers.dev): в неё зашит JSON со ВСЕМИ курсами, тарифы в нём — отдельные строки
  // («Методист: тариф PRO» / «Методист: тариф Специалист», у каждой своя цена и ссылка).
  // Сверено на живом курсе (HR-строительство, единственный тариф): 10 702 ₽/мес и 26 756 ₽/мес
  // из этого JSON день-в-день совпали с ценой на самой странице сайта — значит это не «промо-цена
  // подарка», а обычная текущая цена сайта (сейчас с действующей акцией -60%, до 22.09).
  // Раз это текущая акция — цену не кэшируем надолго, грузим заново при каждом открытии карточки.
  const GIFT_URL = 'https://gift.eduson.workers.dev/';
  let _giftCache = null;
  async function loadGiftCatalog() {
    if (_giftCache) return _giftCache;
    const html = await gmText(GIFT_URL + '?_cb=' + Date.now());
    const key = 'courses: [';
    const at = html.indexOf(key);
    if (at === -1) throw new Error('на странице подарка не нашла список курсов');
    const start = at + key.length - 1;   // указывает на '['
    let depth = 0, end = -1;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end === -1) throw new Error('не нашла конец списка курсов на странице подарка');
    let list;
    try { list = JSON.parse(html.slice(start, end + 1)); } catch (e) { throw new Error('список курсов на странице подарка не разобрался'); }
    if (!Array.isArray(list) || !list.length) throw new Error('список курсов на странице подарка пустой');
    _giftCache = list;
    return list;
  }
  // «Методист: тариф PRO» → база «методист», ярлык «PRO».
  function giftBaseName(course) { return pcNorm(String(course || '').replace(/[:.]?\s*тариф[:\s]+[^,]+$/i, '')); }
  function giftTariffLabel(course) { const m = String(course || '').match(/тариф[:\s]+([^,]+)$/i); return m ? m[1].trim() : ''; }
  // «Мастер + ExcelAi» → «мастер» (тот же тариф, дороже на добавленные нейросети — не считаем
  // отдельным тарифом при подсчёте «сколько тарифов»; см. giftGroupFor — дешёвый вариант побеждает).
  function giftTariffCore(course) { return pcNorm(giftTariffLabel(course).replace(/\+.*$/, '')) || pcNorm(course); }

  // Сопоставляет запись каталога цен (CATALOGUE_URL) с записью подарочного каталога по цене —
  // обе отражают текущую цену сайта (см. комментарий у loadGiftCatalog), а имя тарифа каталог
  // цен часто не несёт («Excel и Google-таблицы» на деле — тариф Мастер курса «Excel», Наталья
  // поймала на живом поиске). При нескольких совпадениях по цене уточняем по общим словам названия.
  function giftMatchByPrice(c, giftList) {
    const target = Math.round(+c.price_from);
    if (!target) return null;
    const cands = giftList.filter(function (o) { return Math.round(+o.price) === target; });
    if (!cands.length) return null;
    if (cands.length === 1) return cands[0];
    const stems = pcNorm(c.course_name).split(' ').filter(function (w) { return w.length > 2; });
    let best = null, bestScore = -1;
    cands.forEach(function (o) {
      const n = pcNorm(o.course);
      const score = stems.filter(function (w) { return n.indexOf(w) !== -1; }).length;
      if (score > bestScore) { bestScore = score; best = o; }
    });
    return bestScore > 0 ? best : cands[0];
  }
  // Внутри одной ссылки каталога цен несколько тарифов делят одно название (см. «siblings» в
  // showResult) — размечаем их коротким «база + тариф» (напр. «Excel Мастер») по цене из
  // подарочного каталога. Группы из одного тарифа не трогаем — переименовывать нечего.
  function buildTariffLabels(catalog, giftList) {
    const byUrl = {};
    catalog.forEach(function (c) {
      const key = pcUrlKey(c.product_url);
      if (!key) return;
      (byUrl[key] = byUrl[key] || []).push(c);
    });
    const labels = new Map();
    Object.keys(byUrl).forEach(function (key) {
      const group = byUrl[key];
      if (group.length < 2) return;
      const base = group.reduce(function (a, b) { return a.course_name.length <= b.course_name.length ? a : b; }).course_name;
      group.forEach(function (c) {
        const m = giftMatchByPrice(c, giftList);
        const t = m && giftTariffLabel(m.course);
        if (t) labels.set(c, base + ' ' + t);
      });
    });
    return labels;
  }
  // Короткие ссылки подарочного каталога иногда идут «семьёй» — общий слаг с тарифным словом
  // на конце (~excel-base-new / ~excel-pro-new / ~excel-master-new — так найдены все 3 тарифа
  // Excel, Наталья поймала, что по имени курса «Excel» и «Excel и Google-таблицы» — это разные
  // строки, хотя это одни и те же 3 тарифа одного курса). Для большинства курсов слаг случайный
  // и этот сигнал просто ничего не добавляет к группировке по имени.
  function giftSlugFamily(url) {
    const m = String(url || '').match(/\/~([a-z0-9-]+)$/i);
    if (!m) return '';
    return m[1].replace(/-(?:base|basic|start|standart|standard|pro|premium|master|max|maximum|specialist|spec|optimal|optimum)(?:-new)?$/i, '').replace(/-new$/i, '');
  }
  // Тарифы ОДНОГО курса в подарочном каталоге — источник правды по составу и цене тарифов
  // (по просьбе Натальи: ссылка на сайт — из CATALOGUE_URL, а gift.eduson.workers.dev ТОЛЬКО
  // для списка тарифов). Объединяем записи, если совпадает имя без «тариф X» (giftBaseName)
  // ИЛИ семья ссылки (giftSlugFamily) — объединением множеств (Excel: 2 разных имени, 1 семья
  // ссылок → всё равно один список из 3 тарифов). Возвращает Map: запись каталога → её группа.
  function buildGiftGroups(giftList) {
    const parent = giftList.map(function (_, i) { return i; });
    function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
    function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }
    const byBase = {}, bySlug = {};
    giftList.forEach(function (o, i) {
      const base = giftBaseName(o.course);
      if (base) { if (base in byBase) union(i, byBase[base]); else byBase[base] = i; }
      const slug = giftSlugFamily(o.url);
      if (slug) { if (slug in bySlug) union(i, bySlug[slug]); else bySlug[slug] = i; }
    });
    const buckets = {};
    giftList.forEach(function (o, i) { const r = find(i); (buckets[r] = buckets[r] || []).push(o); });
    const map = new Map();
    giftList.forEach(function (o, i) { map.set(o, buckets[find(i)]); });
    return map;
  }
  // Каталог цен сайта (catalogue.json) знает не все курсы: часть живых страниц (напр. «SMM-специалист»)
  // там отсутствует, но есть в списке «Подарок 1+1». Раньше «Подбор» искал только по каталогу цен и
  // эти курсы «не видел». Подмешиваем недостающие из подарочного списка. «Недостающий» = ни имени,
  // ни цены нет среди курсов каталога (цена — тот же ключ, по которому giftMatchByPrice сводит
  // записи; так не плодим дубли уже известных курсов под другим названием).
  const GIFT_CLUSTER_DIRS = { 'HR': 'Управление персоналом (HR)', 'IT': 'ИТ-факультет', 'Менеджмент': 'Управление и бизнес' };
  function mergeGiftOnly(catalog, giftList) {
    if (catalog.__giftMerged) return 0;
    catalog.__giftMerged = true;
    const names = {}, prices = {};
    catalog.forEach(function (c) { names[pcNorm(c.course_name)] = 1; prices[Math.round(+c.price_from)] = 1; });
    const only = giftList.filter(function (o) {
      return o && o.course && +o.price > 0 && !names[pcNorm(o.course)] && !prices[Math.round(+o.price)];
    });
    // ссылки: страница сайта / короткая eduson.tv/~… — годятся; PDF-программы и «голый» корень — нет
    const goodUrl = function (u) { return /^https?:\/\/(?:www\.)?eduson\.(?:academy\/[a-z0-9_\-]+|tv\/~[^\s]+)/i.test(String(u || '')); };
    const urlCount = {};
    only.forEach(function (o) { if (goodUrl(o.url)) { const k = pcUrlKey(o.url); urlCount[k] = (urlCount[k] || 0) + 1; } });
    only.forEach(function (o) {
      const ok = goodUrl(o.url);
      // несколько тарифов на одной ссылке — имя без «тариф X», как в каталоге цен (дальше их подпишет buildTariffLabels)
      const shared = ok && urlCount[pcUrlKey(o.url)] > 1;
      const name = shared ? (String(o.course).replace(/[:.]?\s*тариф[:\s]+[^,]+$/i, '').trim() || o.course) : o.course;
      catalog.push({
        course_name: name, product_url: ok ? o.url : '', type: '', duration: '',
        price_from: +o.price, price_per_month_from: 0, installment_period_months: 0,
        groups: [GIFT_CLUSTER_DIRS[o.cluster] || o.cluster || 'Другое'], fromGift: true
      });
    });
    return only.length;
  }
  function pcNorm(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
  }
  // Ссылка/слаг → точное совпадение по product_url; иначе — поиск по названию (по основам слов,
  // чтобы «ландшафтного дизайнера» находило «Ландшафтный дизайнер»).
  function pcFind(list, q) {
    q = String(q || '').trim();
    if (!q) return [];
    // Голое слово-слаг (без дефиса, напр. «excel») НЕ считаем ссылкой — так оно попадает в
    // полнотекстовый поиск по названию ниже, а не отсекается точным совпадением по одной ссылке
    // (на одну страницу сайта может продаваться несколько курсов с разными названиями и ценами).
    // Ссылки бывают двух видов: с сайта (eduson.academy/…) и короткие из таблицы цен (eduson.tv/~…).
    const m = q.match(/eduson\.(?:academy|tv)\/([a-z0-9_~\-]+)/i) || (/^[a-z0-9_\-]+-[a-z0-9_\-]+$/i.test(q) ? [null, q] : null);
    if (m) {
      const slug = m[1].toLowerCase();
      const byUrl = list.filter(function (c) { return String(c.product_url || '').toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() === slug; });
      if (byUrl.length || /eduson\.(?:academy|tv)/i.test(q)) return byUrl;
    }
    const stems = pcNorm(q).split(' ').filter(Boolean).map(function (t) { return t.length > 5 ? t.slice(0, Math.max(5, t.length - 4)) : t; });
    if (!stems.length) return [];
    return list.map(function (c) {
      const n = pcNorm(c.course_name);
      if (!stems.every(function (s) { return n.indexOf(s) !== -1; })) return null;
      return { c: c, score: (n === pcNorm(q) ? -1000 : 0) + n.length };
    }).filter(Boolean).sort(function (a, b) { return a.score - b.score; }).slice(0, 10).map(function (x) { return x.c; });
  }
  function pcUrlKey(url) { return String(url || '').toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, ''); }
  function pcMoney(n) { return Math.round(n).toLocaleString('ru-RU') + ' ₽'; }
  function ruPlural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return n + ' ' + one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return n + ' ' + few;
    return n + ' ' + many;
  }
  function pcDate(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
  }
  // Выигранные сделки клиента с бюджетом > 0 (свежие первыми).
  async function pcLoadDeals() {
    const ids = await amoAllDealIds();
    if (!ids.length) return [];
    const res = await Promise.all(ids.slice(0, 25).map(function (id) {
      return gmFetch('https://eduson.amocrm.ru/api/v4/leads/' + id).catch(function (e) { return e && e.message === 'NOAUTH' ? { __noauth: true } : null; });
    }));
    if (res.some(function (r) { return r && r.__noauth; })) throw new Error('NOAUTH');
    const out = [];
    res.forEach(function (l) {
      if (!l || !l.id || l.status_id !== 142 || !(+l.price > 0)) return;
      const f = (l.custom_fields_values || []).find(function (x) { return /^(Продукт для шаблонов|Категория продукта)$/i.test(x.field_name || ''); });
      const course = f && f.values && f.values[0] && String(f.values[0].value || '').trim();
      out.push({ id: String(l.id), name: course || String(l.name || ('сделка ' + l.id)).replace(/\s+/g, ' ').trim(), price: +l.price, closedAt: l.closed_at || 0 });
    });
    out.sort(function (a, b) { return b.closedAt - a.closedAt; });
    return out;
  }

  function renderPickCourse(body) {
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:2px;', 'Подбор курса (акция 1+1)'));
    body.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;line-height:1.4;', 'Цена курса из каталога сайта против бюджета студента из амо.'));

    // ── бюджет ──
    body.appendChild(elt('div', fieldLabel, 'Бюджет студента'));
    const dealsBox = elt('div', 'display:flex;flex-direction:column;gap:4px;');
    const dealsNote = elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;', 'Ищу оплаченные сделки в амо…');
    body.appendChild(dealsNote);
    body.appendChild(dealsBox);
    const budgetInput = elt('input', inputCss + 'margin-top:6px;font-weight:800;font-size:14px;');
    budgetInput.placeholder = 'бюджет, ₽ (можно вписать вручную)';
    body.appendChild(budgetInput);
    body.appendChild(elt('div', fieldLabel, 'Цена курса, ₽ (необязательно)'));
    const priceRow = elt('div', 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;');
    body.appendChild(priceRow);
    const [minInput, maxInput] = ['От', 'До'].map(function (label) {
      const field = elt('label', 'display:block;');
      field.appendChild(elt('span', 'display:block;font-size:11px;font-weight:700;color:#6B7280;margin-bottom:3px;', label));
      const input = elt('input', inputCss + 'font-weight:800;font-size:14px;');
      input.inputMode = 'numeric';
      input.setAttribute('aria-label', 'Цена курса ' + label.toLowerCase() + ', ₽');
      field.appendChild(input);
      priceRow.appendChild(field);
      return input;
    });
    // замена курса: на новый курс идёт бюджет минус доля уже пройденного. Галочка нужна, чтобы обычный
    // подбор (1+1) не трогать; процент подтягивается из кабинета студента только после включения.
    const replCb = elt('input', 'margin:0;flex:0 0 auto;cursor:pointer;');
    replCb.type = 'checkbox';
    const replRow = elt('label', 'display:flex;align-items:center;gap:7px;margin-top:9px;font-size:12px;font-weight:800;color:#111827;cursor:pointer;');
    replRow.appendChild(replCb);
    replRow.appendChild(document.createTextNode('🔄 Замена курса — вычесть пройденное'));
    body.appendChild(replRow);
    const replBox = elt('div', 'display:none;');
    body.appendChild(replBox);
    replBox.appendChild(elt('div', fieldLabel, 'Пройдено, %'));
    const progInput = elt('input', inputCss + 'font-weight:800;font-size:14px;');
    progInput.placeholder = 'например, 30';
    progInput.inputMode = 'numeric';
    replBox.appendChild(progInput);
    const planWrap = elt('div', 'margin-top:5px;');
    replBox.appendChild(planWrap);
    const progNote = elt('div', 'margin-top:4px;font-size:10.5px;font-weight:700;color:#9CA3AF;line-height:1.4;');
    replBox.appendChild(progNote);
    const availLine = elt('div', 'margin-top:6px;font-size:12.5px;font-weight:800;color:#166534;line-height:1.4;display:none;');
    replBox.appendChild(availLine);

    // ── курс ──
    body.appendChild(elt('div', fieldLabel, 'Курс — ссылка с сайта или название'));
    const q = elt('input', inputCss);
    q.type = 'search';
    q.placeholder = 'https://eduson.academy/… или «ландшафтный дизайнер»';
    body.appendChild(q);
    const listBox = elt('div', 'margin-top:4px;border:1px solid #EEF2F5;border-radius:9px;display:none;max-height:210px;overflow:auto;');
    body.appendChild(listBox);
    const result = elt('div', 'margin-top:9px;');
    body.appendChild(result);
    const statusEl = elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:8px;', 'Загружаю каталог цен…');
    body.appendChild(statusEl);

    let catalog = null, chosen = null, deals = [], giftList = null, giftLabels = null, giftGroups = null;
    const checked = {};
    const labelFor = function (c) { return (giftLabels && giftLabels.get(c)) || c.course_name; };
    // Тарифы курса — ТОЛЬКО из подарочного каталога (см. buildGiftGroups), ссылка на сайт — из
    // каталога цен (product_url) остаётся как была. null, пока подарочный каталог не загрузился.
    // Внутри группы дедуп по «ядру» тарифа (giftTariffCore) — Excel даёт 6 строк «сырых»
    // (Базовый/PRO/Мастер × с/без ExcelAi), а тарифов на самом деле 3: побеждает более дешёвый
    // вариант (без доп. нейросетей), чтобы «сколько тарифов» считалось верно.
    const giftGroupFor = function (c) {
      if (!giftList || !giftGroups) return null;
      const m = giftMatchByPrice(c, giftList);
      const raw = m && giftGroups.get(m);
      if (!raw) return null;
      const byCore = {};
      raw.forEach(function (o) {
        const core = giftTariffCore(o.course);
        if (!byCore[core] || +o.price < +byCore[core].price) byCore[core] = o;
      });
      return Object.keys(byCore).map(function (k) { return byCore[k]; });
    };
    const rawBudget = function () { return parseInt(String(budgetInput.value || '').replace(/\D/g, ''), 10) || 0; };
    const progress = function () { return replCb.checked ? Math.min(parseInt(String(progInput.value || '').replace(/\D/g, ''), 10) || 0, 100) : 0; };
    // бюджет для сравнений = бюджет из амо × (100 − % пройденного) / 100
    const budget = function () { return Math.round(rawBudget() * (100 - progress()) / 100); };
    function updateAvail() {
      const raw = rawBudget(), p = progress();
      availLine.style.display = raw && p ? 'block' : 'none';
      if (raw && p) availLine.textContent = '🧮 Доступно на замену: ' + pcMoney(budget()) + ' (бюджет ' + pcMoney(raw) + ' − ' + p + '% пройденного)';
    }
    // Процент — из кабинета студента, как в Возврат-мастере: админка → кабинет → учебный план → шапка «Пройдено N%».
    // Грузим лениво (при первом включении галочки): страницы админки и плана тяжёлые.
    let acctAsked = false, typedByHand = false;
    function applyPct(planUrl, planName) {
      progNote.style.color = '#9CA3AF';
      progNote.textContent = 'Смотрю процент в кабинете студента…';
      planPct(planUrl).then(function (pct) {
        if (pct === '') { progNote.style.color = '#B45309'; progNote.textContent = 'В кабинете процент не нашла — впиши руками.'; return; }
        if (!typedByHand) { progInput.value = pct; onBudgetChange(); }
        progNote.style.color = '#166534';
        progNote.textContent = 'Из кабинета: «' + planName + '» — ' + pct + '% (можно поправить)';
      }).catch(function (e) {
        progNote.style.color = '#B45309';
        progNote.textContent = (e && e.message === 'NOAUTH') ? 'Не пустило на www.eduson.tv — открой админку в соседней вкладке, войди и включи галочку заново. Или впиши % руками.'
          : '🙀 Процент не подтянулся (' + ((e && e.message) || 'ошибка') + ') — впиши руками.';
      });
    }
    function loadProgress() {
      acctAsked = true;
      progNote.style.color = '#9CA3AF';
      progNote.textContent = 'Ищу студента в админке…';
      resolveStudentAccount().then(function (a) { return accountLessons(a.uid, a.course); }).then(function (d) {
        const plans = d.plans || [];
        if (plans.length > 1) {          // у студента несколько программ — выбираем ту, по которой замена
          const sel = elt('select', inputCss + 'font-size:11.5px;font-weight:700;');
          plans.forEach(function (p) { const o = elt('option', '', p.name); o.value = p.url; if (p.url === d.planKey) o.selected = true; sel.appendChild(o); });
          sel.onchange = function () {
            const p = plans.find(function (x) { return x.url === sel.value; });
            typedByHand = false;
            if (p) applyPct(p.url, p.name);
          };
          planWrap.appendChild(sel);
        }
        applyPct(d.planKey, d.planName);
      }).catch(function (e) {
        acctAsked = false;
        progNote.style.color = '#B45309';
        progNote.textContent = (e && e.message === 'NOAUTH') ? 'Не пустило на www.eduson.tv — открой админку в соседней вкладке, войди и включи галочку заново. Или впиши % руками.'
          : '🙀 ' + ((e && e.message) || 'Не получилось') + ' — впиши % руками.';
      });
    }
    replCb.addEventListener('change', function () {
      replBox.style.display = replCb.checked ? 'block' : 'none';
      if (replCb.checked && !acctAsked) loadProgress();
      onBudgetChange();
    });
    progInput.addEventListener('input', function () { typedByHand = true; });

    function showResult() {
      result.innerHTML = '';
      if (!chosen) return;
      const c = chosen, price = +c.price_from, per = +c.price_per_month_from, months = +c.installment_period_months;
      const card = elt('div', 'border:1px solid ' + ACC_BD + ';background:#F0F9FF;border-radius:12px;padding:10px 12px;');
      card.appendChild(elt('div', 'font-size:11px;color:#6B7280;font-weight:700;line-height:1.35;', [c.type, c.duration].filter(Boolean).join(' · ')));
      card.appendChild(elt('div', 'font-weight:900;font-size:15px;color:' + ACC_DEEP + ';margin-top:2px;', labelFor(c)));
      card.appendChild(elt('div', 'font-weight:900;font-size:20px;color:#111827;margin-top:6px;', pcMoney(price)));
      if (per > 0 && months > 0) card.appendChild(elt('div', 'font-size:11px;color:#6B7280;font-weight:700;margin-top:1px;', pcMoney(per) + ' × ' + months + ' мес.'));
      const b = budget();
      if (!rawBudget()) {
        card.appendChild(elt('div', 'font-size:12px;color:#B45309;font-weight:800;margin-top:8px;', 'Впиши бюджет студента выше — сравню.'));
      } else {
        const diff = b - price;
        const ok = diff >= 0;
        card.appendChild(elt('div', 'font-size:14px;font-weight:900;margin-top:8px;color:' + (ok ? '#166534' : '#B91C1C') + ';',
          ok ? ('✅ Подходит — останется ' + pcMoney(diff)) : ('❌ Не хватает ' + pcMoney(-diff))));
        card.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;margin-top:2px;', (progress() ? 'Доступно ' : 'Бюджет ') + pcMoney(b) + ' − курс ' + pcMoney(price)));
      }
      if (c.product_url) {
        const btn = elt('div', 'display:inline-block;margin-top:9px;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11px;padding:5px 10px;border-radius:8px;cursor:pointer;', '📋 Скопировать ссылку');
        btn.onclick = function () { copyText(c.product_url); toast('Ссылка на курс скопирована'); };
        card.appendChild(btn);
      }
      result.appendChild(card);
      // Тарифы курса — ТОЛЬКО из подарочного каталога (giftGroupFor, см. buildGiftGroups), сама
      // ссылка на курс — из каталога цен (product_url), как и была. Разделение по просьбе Натальи:
      // на сайте это одна страница (product_url) с несколькими тарифными карточками — какую цену
      // показать, решает JS уже в браузере (проверено вживую на eduson.academy/excel — 3 тарифа
      // на одной ссылке), поэтому точные тарифы+цены берём готовыми из «Подарок 1+1».
      const gRows = giftGroupFor(c);
      if (gRows && gRows.length) {
        const sorted = gRows.slice().sort(function (a, b) { return a.price - b.price; });
        const box = elt('div', 'margin-top:9px;border-top:1px solid ' + ACC_BD + ';padding-top:8px;');
        box.appendChild(elt('div', fieldLabel + 'margin:0 0 4px;', labelFor(c) + ' — ' + ruPlural(sorted.length, 'тариф', 'тарифа', 'тарифов') + ' на сайте сейчас'));
        sorted.forEach(function (o) {
          const row = elt('div', 'display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12px;font-weight:700;padding:3px 0;');
          row.appendChild(elt('span', 'color:#374151;', giftTariffLabel(o.course) || o.course));
          const priceWrap = elt('span', 'white-space:nowrap;');
          priceWrap.appendChild(elt('span', 'color:' + ACC_DEEP + ';', pcMoney(o.price)));
          if (o.fullPrice > o.price) priceWrap.appendChild(elt('span', 'color:#9CA3AF;font-weight:600;text-decoration:line-through;margin-left:5px;font-size:10.5px;', pcMoney(o.fullPrice)));
          row.appendChild(priceWrap);
          box.appendChild(row);
        });
        box.appendChild(elt('div', 'font-size:10px;color:#9CA3AF;font-weight:600;margin-top:3px;', 'Ссылка на сайт ниже — одна на все тарифы, студент выбирает нужный уже на странице. Цена с учётом текущей акции сайта, может измениться.'));
        card.appendChild(box);
      }
      if (c.product_url) {
        const tBtn = elt('div', 'display:inline-block;margin-top:9px;margin-left:6px;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11px;padding:5px 10px;border-radius:8px;cursor:pointer;', '📶 Тарифы на сайте');
        tBtn.onclick = function () { window.open(c.product_url, '_blank'); };
        card.appendChild(tBtn);
      }
    }

    // Несколько тарифов одного курса делят одну ссылку (см. showResult) — в списке результатов
    // это не должно выглядеть как две разные (одинаковые) ссылки подряд. Схлопываем по ссылке,
    // строка представляет всю группу; сама разбивка по тарифам — уже в карточке после выбора.
    function urlGroup(c) {
      const key = pcUrlKey(c.product_url);
      return key ? catalog.filter(function (o) { return pcUrlKey(o.product_url) === key; }) : [c];
    }
    function dedupeByUrl(list) {
      const seen = {}, out = [];
      list.forEach(function (c) {
        const key = pcUrlKey(c.product_url);
        if (key) { if (seen[key]) return; seen[key] = true; }
        out.push(c);
      });
      return out;
    }
    function drawList(found) {
      listBox.innerHTML = '';
      if (found.length <= 1) { listBox.style.display = 'none'; return; }
      listBox.style.display = 'block';
      found.forEach(function (c) {
        const row = elt('div', 'padding:6px 9px;cursor:pointer;border-bottom:1px solid #F3F4F6;font-size:12px;font-weight:700;color:#111827;');
        // Число тарифов и цена «от» — из подарочного каталога (giftGroupFor), он один знает
        // ПОЛНЫЙ состав тарифов курса (каталог цен у части курсов их недосчитывает — см. showResult).
        // Пока подарочный каталог не загрузился, считаем по ссылке каталога цен (грубее, но лучше,
        // чем ничего) — onQuery/tryBuildLabels перерисуют список точнее, как только он придёт.
        const gGroup = giftGroupFor(c);
        const catGroup = urlGroup(c);
        if (gGroup && gGroup.length > 1) {
          const base = catGroup.length > 1
            ? catGroup.reduce(function (a, b) { return a.course_name.length <= b.course_name.length ? a : b; }).course_name
            : labelFor(c);
          const min = Math.min.apply(null, gGroup.map(function (o) { return +o.price; }));
          row.appendChild(document.createTextNode(base));
          row.appendChild(elt('span', 'color:#9CA3AF;font-weight:600;margin-left:6px;', 'от ' + pcMoney(min) + ' · ' + ruPlural(gGroup.length, 'тариф', 'тарифа', 'тарифов')));
        } else if (catGroup.length > 1) {
          const base = catGroup.reduce(function (a, b) { return a.course_name.length <= b.course_name.length ? a : b; }).course_name;
          const min = Math.min.apply(null, catGroup.map(function (o) { return +o.price_from; }));
          row.appendChild(document.createTextNode(base));
          row.appendChild(elt('span', 'color:#9CA3AF;font-weight:600;margin-left:6px;', 'от ' + pcMoney(min) + ' · ' + ruPlural(catGroup.length, 'тариф', 'тарифа', 'тарифов')));
        } else {
          row.appendChild(document.createTextNode(labelFor(c)));
          row.appendChild(elt('span', 'color:#9CA3AF;font-weight:600;margin-left:6px;', pcMoney(+c.price_from)));
        }
        row.onmouseenter = function () { row.style.background = '#F0F9FF'; };
        row.onmouseleave = function () { row.style.background = 'transparent'; };
        row.onclick = function () { chosen = c; listBox.style.display = 'none'; showResult(); };
        listBox.appendChild(row);
      });
    }

    function onQuery() {
      if (!catalog) return;
      const val = q.value.trim();
      chosen = null;
      if (!val) { listBox.style.display = 'none'; result.innerHTML = ''; return; }
      const found = dedupeByUrl(pcFind(catalog, val));
      if (!found.length) {
        listBox.style.display = 'none';
        result.innerHTML = '';
        const isLink = /eduson\.academy/i.test(val);
        result.appendChild(elt('div', 'font-size:12px;color:#B45309;font-weight:800;', isLink
          ? 'Этого курса нет ни в каталоге цен, ни в списке «Подарок 1+1» — цену здесь показать не могу, она считается только на самой странице сайта.'
          : 'Не нашла такой курс. Попробуй другое слово из названия или вставь ссылку.'));
        const lm = isLink && val.match(/https?:\/\/[^\s]+/i);
        if (lm) {
          const ob = elt('div', 'display:inline-block;margin-top:8px;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11px;padding:5px 10px;border-radius:8px;cursor:pointer;', '🔗 Открыть страницу курса');
          ob.onclick = function () { window.open(lm[0], '_blank'); };
          result.appendChild(ob);
        }
        return;
      }
      if (found.length === 1) { chosen = found[0]; listBox.style.display = 'none'; showResult(); return; }
      result.innerHTML = '';
      drawList(found);
    }
    // ── все подходящие курсы: галочки ТОЛЬКО у направлений, курсы внутри — просто список ──
    const NO_DIR = 'Другое';
    const allBtn = elt('div', 'margin-top:12px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12px;padding:8px 0;border-radius:8px;cursor:pointer;', '📚 Показать все подходящие курсы');
    const allBox = elt('div', 'margin-top:8px;display:none;');
    body.appendChild(allBtn);
    body.appendChild(allBox);
    const pickedDirs = {}, seenDirs = {};
    const PREVIEW_COURSES = 3;
    let allOpen = false, listExpanded = false, dirsOpen = false;
    const dirsOf = function (c) { return (c.groups && c.groups.length) ? c.groups : [NO_DIR]; };
    const courseKey = function (c) { return c.product_url || c.course_name; };
    function priceBound(input) {
      const digits = input.value.replace(/\D/g, '');
      return digits ? Number(digits) : null;
    }
    function fitInfo() {
      const hasBudget = rawBudget() > 0;
      const lo = priceBound(minInput), max = priceBound(maxInput);
      const hasRange = lo !== null || max !== null;
      const hi = Math.min(hasBudget ? budget() : Infinity, max ?? Infinity);
      const fit = (hasBudget || hasRange) ? catalog.filter(function (c) { return +c.price_from >= (lo ?? 0) && +c.price_from <= hi; }) : [];
      const count = {};
      fit.forEach(function (c) { dirsOf(c).forEach(function (d) { count[d] = (count[d] || 0) + 1; }); });
      const dirs = Object.keys(count).sort(function (a, z) { return count[z] - count[a] || a.localeCompare(z, 'ru'); });
      return { lo, hi, max, hasBudget, hasRange, fit, count, dirs };
    }
    // Отмеченные направления → [{dir, items}]; курс, входящий в несколько направлений, показываем один раз.
    function pickedGroups(info) {
      const used = {}, out = [];
      info.dirs.forEach(function (d) {
        if (!pickedDirs[d]) return;
        const items = info.fit.filter(function (c) { return !used[courseKey(c)] && dirsOf(c).indexOf(d) !== -1; })
          .sort(function (a, z) { return +a.price_from - +z.price_from; });
        items.forEach(function (c) { used[courseKey(c)] = 1; });
        if (items.length) out.push({ dir: d, items: items });
      });
      return out;
    }
    function studentMessage(info, groups) {
      const lines = [info.hasBudget
        ? 'Здравствуйте! Подобрала для вас курсы, которые подходят по сумме вашей оплаты:'
        : 'Здравствуйте! Подобрала для вас варианты обучения:', ''];
      groups.forEach(function (g) {
        lines.push(g.dir);
        g.items.forEach(function (c) { lines.push('• ' + labelFor(c) + (c.product_url ? ' - ' + c.product_url : '')); });
        lines.push('');
      });
      lines.push('Напишите, какой курс вам подходит, — мы его подключим.');
      return lines.join('\n');
    }
    function renderAll() {
      allBox.innerHTML = '';
      allBox.style.display = allOpen ? 'block' : 'none';
      allBtn.textContent = allOpen ? '📚 Скрыть список подходящих курсов' : '📚 Показать все подходящие курсы';
      if (!allOpen) return;
      if (!catalog) { allBox.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;', 'Каталог цен ещё грузится…')); return; }
      const info = fitInfo();
      const noticeCss = 'font-size:11.5px;color:#B45309;font-weight:800;';
      if (!info.hasBudget && !info.hasRange) {
        allBox.appendChild(elt('div', noticeCss, 'Укажи бюджет студента или границы цены.'));
        return;
      }
      if (info.lo !== null && info.max !== null && info.lo > info.max) {
        allBox.appendChild(elt('div', noticeCss, 'Цена «От» должна быть меньше или равна цене «До».'));
        return;
      }
      if (info.lo !== null && info.lo > info.hi) {
        allBox.appendChild(elt('div', noticeCss, 'Минимальная цена выше доступного бюджета ' + pcMoney(info.hi) + '.'));
        return;
      }
      const priceRange = [info.lo === null ? '' : 'от ' + pcMoney(info.lo), info.hi === Infinity ? '' : 'до ' + pcMoney(info.hi)].filter(Boolean).join(' ');
      if (!info.fit.length) {
        allBox.appendChild(elt('div', 'font-size:11.5px;color:#B91C1C;font-weight:800;', 'Курсов с ценой ' + priceRange + ' не нашла.'));
        return;
      }
      // Все направления отмечены по умолчанию; если куратор что-то снял — это запоминается, отмечаются только новые.
      info.dirs.forEach(function (d) { if (!seenDirs[d]) { seenDirs[d] = true; pickedDirs[d] = true; } });
      allBox.appendChild(elt('div', 'font-size:11.5px;font-weight:800;color:#1F2937;', 'Подходит курсов: ' + info.fit.length + ' из ' + catalog.length + (info.hasRange ? ' (цена ' + priceRange + ')' : '') + '.'));
      // Направления спрятаны за кнопкой — раскрываются по клику.
      const dirsToggle = elt('div', 'margin-top:6px;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:12px;padding:7px 10px;border-radius:8px;cursor:pointer;', '');
      const dirsWrap = elt('div', 'margin-top:6px;display:' + (dirsOpen ? 'block' : 'none') + ';');
      allBox.appendChild(dirsToggle);
      allBox.appendChild(dirsWrap);
      const selAll = elt('div', 'display:inline-block;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:11px;padding:4px 10px;border-radius:8px;cursor:pointer;', 'Выбрать все');
      dirsWrap.appendChild(selAll);
      const cbs = [];
      const updateToggle = function () {
        const n = info.dirs.filter(function (d) { return pickedDirs[d]; }).length;
        dirsToggle.textContent = (dirsOpen ? '▲ ' : '▼ ') + 'Направления' + (n ? ' — выбрано ' + n : '') + ' (' + info.dirs.length + ')';
      };
      dirsToggle.onclick = function () { dirsOpen = !dirsOpen; dirsWrap.style.display = dirsOpen ? 'block' : 'none'; updateToggle(); };
      const syncSelAll = function () {
        selAll.textContent = info.dirs.every(function (d) { return pickedDirs[d]; }) ? 'Снять все' : 'Выбрать все';
        updateToggle();
      };
      const dirsBox = elt('div', 'display:flex;flex-direction:column;gap:4px;margin-top:6px;');
      const listEl = elt('div', 'margin-top:8px;');
      const drawList = function () {
        listEl.innerHTML = '';
        const groups = pickedGroups(info);
        if (!groups.length) { listEl.appendChild(elt('div', 'font-size:11px;color:#9CA3AF;font-weight:600;', 'Раскрой «Направления» и отметь нужные.')); return; }
        // Чтобы не занимать пол-экрана, показываем только 3 курса; «Показать ещё» раскрывает остальные.
        const total = groups.reduce(function (a, g) { return a + g.items.length; }, 0);
        let left = listExpanded ? Infinity : PREVIEW_COURSES;
        groups.forEach(function (g) {
          const shown = g.items.slice(0, left);
          if (!shown.length) return;
          left -= shown.length;
          listEl.appendChild(elt('div', 'font-size:10px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#6B7280;margin:8px 0 3px;', g.dir + ' (' + g.items.length + ')'));
          shown.forEach(function (c) {
            const row = elt('div', 'display:flex;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;color:#111827;padding:3px 2px;border-bottom:1px solid #F3F4F6;');
            row.appendChild(elt('span', 'min-width:0;', labelFor(c)));
            row.appendChild(elt('span', 'flex:0 0 auto;color:#6B7280;font-weight:600;', pcMoney(+c.price_from)));
            listEl.appendChild(row);
          });
        });
        if (total > PREVIEW_COURSES) {
          const more = elt('div', 'margin-top:6px;text-align:center;color:' + ACC + ';font-weight:800;font-size:11.5px;padding:4px 0;cursor:pointer;',
            listExpanded ? '▲ Свернуть' : '▼ Показать ещё (' + (total - PREVIEW_COURSES) + ')');
          more.onclick = function () { listExpanded = !listExpanded; drawList(); };
          listEl.appendChild(more);
        }
        const cp =elt('div', 'margin-top:9px;text-align:center;background:#fff;color:' + ACC + ';border:1.5px solid ' + ACC_BD + ';font-weight:800;font-size:12px;padding:7px 0;border-radius:8px;cursor:pointer;', '📋 Скопировать список для студента');
        cp.onclick = function () { copyText(studentMessage(info, groups)); toast('Список для студента скопирован'); };
        listEl.appendChild(cp);
      };
      info.dirs.forEach(function (d) {
        const row = elt('label', 'display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;color:#111827;cursor:pointer;background:#fff;border:1px solid #E5E7EB;border-radius:9px;padding:5px 8px;');
        const cb = elt('input', 'margin:0;flex:0 0 auto;cursor:pointer;');
        cb.type = 'checkbox';
        cb.checked = !!pickedDirs[d];
        cb.addEventListener('change', function () { pickedDirs[d] = cb.checked; syncSelAll(); drawList(); });
        cbs.push(cb);
        row.appendChild(cb);
        row.appendChild(elt('span', 'flex:1 1 auto;', d));
        row.appendChild(elt('span', 'flex:0 0 auto;color:#9CA3AF;font-weight:600;', String(info.count[d])));
        dirsBox.appendChild(row);
      });
      selAll.onclick = function () {
        const on = !info.dirs.every(function (d) { return pickedDirs[d]; });
        info.dirs.forEach(function (d) { pickedDirs[d] = on; });
        cbs.forEach(function (cb) { cb.checked = on; });
        syncSelAll();
        drawList();
      };
      dirsWrap.appendChild(dirsBox);
      allBox.appendChild(listEl);
      syncSelAll();
      drawList();
    }
    allBtn.onclick = function () { allOpen = !allOpen; renderAll(); };
    const refreshAll = function () { if (allOpen) renderAll(); };

    q.addEventListener('input', onQuery);
    const onBudgetChange = function () { updateAvail(); showResult(); refreshAll(); };
    budgetInput.addEventListener('input', onBudgetChange);
    progInput.addEventListener('input', onBudgetChange);
    minInput.addEventListener('input', refreshAll);
    maxInput.addEventListener('input', refreshAll);

    function renderDeals() {
      dealsBox.innerHTML = '';
      deals.forEach(function (d) {
        const row = elt('label', 'display:flex;align-items:flex-start;gap:7px;font-size:11.5px;font-weight:700;color:#111827;cursor:pointer;line-height:1.35;background:#fff;border:1px solid #E5E7EB;border-radius:9px;padding:5px 8px;');
        const cb = elt('input', 'margin:2px 0 0;flex:0 0 auto;cursor:pointer;');
        cb.type = 'checkbox';
        cb.checked = !!checked[d.id];
        cb.addEventListener('change', function () { checked[d.id] = cb.checked; syncBudget(); });
        row.appendChild(cb);
        row.appendChild(elt('span', 'flex:1 1 auto;min-width:0;', d.name + '  ·  ' + pcMoney(d.price) + (d.closedAt ? '  ·  ' + pcDate(d.closedAt) : '')));
        dealsBox.appendChild(row);
      });
    }
    function syncBudget() {
      const sum = deals.reduce(function (a, d) { return a + (checked[d.id] ? d.price : 0); }, 0);
      budgetInput.value = sum ? String(Math.round(sum)) : '';
      onBudgetChange();
    }

    // Как только оба каталога готовы — размечаем тарифы (buildTariffLabels) и перерисовываем
    // уже показанное (список / выбранную карточку / «показать все»), не дожидаясь нового ввода.
    function tryBuildLabels() {
      if (!catalog || !giftList || giftLabels) return;
      const added = mergeGiftOnly(catalog, giftList);
      if (added) statusEl.textContent = 'В каталоге ' + catalog.length + ' курсов (из них ' + added + ' — только из списка «Подарок 1+1»).';
      giftLabels = buildTariffLabels(catalog, giftList);
      giftGroups = buildGiftGroups(giftList);
      onQuery();
      if (chosen) showResult();
      refreshAll();
    }
    loadCatalogue().then(function (list) {
      catalog = list;
      statusEl.textContent = 'В каталоге ' + list.length + ' курсов.';
      onQuery();
      refreshAll();
      tryBuildLabels();
    }).catch(function (e) {
      statusEl.style.color = '#B45309';
      statusEl.textContent = '🙀 Не получилось загрузить каталог цен (' + ((e && e.message) || 'сеть') + '). Обнови вкладку или посмотри цену на сайте.';
    });
    // Не критично, если не загрузится — без него просто не будет коротких «база + тариф» подписей
    // (labelFor вернёт исходное имя из каталога цен, как раньше).
    loadGiftCatalog().then(function (list) { giftList = list; tryBuildLabels(); }).catch(function () {});

    pcLoadDeals().then(function (list) {
      deals = list;
      if (!deals.length) {
        dealsNote.textContent = 'Оплаченных сделок в амо не нашла — впиши бюджет вручную.';
        return;
      }
      dealsNote.textContent = deals.length > 1
        ? 'Найдено сделок: ' + deals.length + '. Отметь те, что складываем в бюджет (доплата, второй курс):'
        : 'Оплаченная сделка:';
      // по умолчанию: самая свежая + те, что закрыты в пределах месяца от неё (доплаты / второй курс сразу)
      const newest = deals[0].closedAt;
      deals.forEach(function (d) { checked[d.id] = !newest || !d.closedAt || (newest - d.closedAt) <= 31 * 86400; });
      renderDeals();
      syncBudget();
    }).catch(function (e) {
      dealsNote.style.color = '#B45309';
      dealsNote.textContent = (e && e.message === 'NOAUTH')
        ? '🙀 amo не пустило — открой eduson.amocrm.ru в соседней вкладке, войди и открой вкладку снова. Бюджет можно вписать вручную.'
        : '🙀 Сделки не прочитались — впиши бюджет вручную.';
    });
  }

  /* ---------- под-вкладка «Добавить курс» ---------- */
  // Выдаёт студенту курс в суперюзер прямо из OmniDesk (ручной путь: суперюзер → «Создать
  // нового пользователя» → Company ID + amo id → «Создать и добавить»; нет суперюзера — сначала
  // создать по Amo Contact ID). Все три шага — обычные Rails-формы админки www.eduson.tv.
  let _admCsrf = '';
  async function adminCsrf() {
    if (_admCsrf) return _admCsrf;
    const html = await gmText(EDU_ADMIN + '/admin/super_users/new?language=ru');
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const m = html.match(/name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/name=["']authenticity_token["'][^>]*value=["']([^"']+)["']/i);
    if (!m) throw new Error('не нашла токен админки');
    _admCsrf = m[1];
    return _admCsrf;
  }
  function gmPostFollow(url, params) {
    const data = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'POST', url: url, timeout: 40000,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        data: data,
        onload: function (res) {
          if (res.status === 401 || res.status === 403) reject(new Error('NOAUTH'));
          else resolve({ status: res.status, finalUrl: res.finalUrl || url, text: res.responseText || '' });
        },
        onerror: function () { reject(new Error('сеть')); },
        ontimeout: function () { reject(new Error('долго не отвечает')); }
      });
    });
  }
  // Порядок выдачи при поиске курса для выдачи (вкладка «Добавить курс»): в админке на одно
  // «чистое» название курса приходятся десятки корпоративных копий (курс + компания-заказчик,
  // одна на юрлицо), демоверсий и архивных — они забивают выдачу, а нужный курс тонет среди
  // них. Сортируем: 0 самые короткие чистые названия (без тарифа/юрлица/демо/архива) →
  // 1 с пометкой тарифа (Базовый/PRO/Мастер и т.п.) → 2 юрлицо/демо/архив — всё это в конце,
  // внутри каждой группы — от короткого названия к длинному.
  // Границу слова делаем вручную: \b в JS — ASCII-граница, кириллицу не видит
  // (проверено: /\bооо\b/i.test('ооо') === false, а не должно быть).
  function hasWordCI(s, word) {
    return new RegExp('(?:^|[^a-zа-яё0-9])' + word + '(?:[^a-zа-яё0-9]|$)', 'i').test(s);
  }
  const COURSE_TARIFF_WORDS = ['базовый', 'базовая', 'стандарт', 'премиум', 'максимум', 'мастер',
    'старт', 'стартовый', 'эксперт', 'экспертный', 'продвинутый', 'расширенный', 'ультра',
    'начальный', 'мини', 'вип', 'vip', 'lite', 'лайт', 'pro', 'про', 'профи', 'профессионал', 'профессиональный'];
  function courseVariantRank(name) {
    const s = String(name || '');
    if (/архив/i.test(s)) return 2;
    if (/демо/i.test(s)) return 2;
    if (hasWordCI(s, '(?:ооо|ип|зао|оао|пао|ао)') || /\.\s+\S/.test(s)) return 2;
    if (COURSE_TARIFF_WORDS.some(function (w) { return hasWordCI(s, w); })) return 1;
    return 0;
  }
  // Список курсов админки — это server-side DataTables: настоящие строки отдаёт JSON-эндпоинт
  // (обычный GET страницы приходит без строк). Дёргаем его напрямую, с X-Requested-With (gmFetch).
  async function adminCompanySearch(q) {
    const u = EDU_ADMIN + '/admin/companies?language=ru&draw=1&start=0&length=100'
      + '&columns%5B0%5D%5Bdata%5D=name&columns%5B0%5D%5Bname%5D=name&columns%5B0%5D%5Bsearchable%5D=true'
      + '&order%5B0%5D%5Bcolumn%5D=1&order%5B0%5D%5Bdir%5D=desc'
      + '&search%5Bvalue%5D=&search%5Bregex%5D=false&_=' + Date.now()
      + '&q=' + encodeURIComponent(q);
    const j = await gmFetch(u); // gmFetch шлёт X-Requested-With + парсит JSON; NOAUTH → бросит сам
    const rows = (j && j.data) || [];
    const out = [];
    rows.forEach(function (r) {
      const cell = String(r.name || '');
      const m = cell.match(/\/admin\/companies\/(\d+)/);
      const name = cell.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (m && name && !out.some(function (x) { return x.id === m[1]; })) out.push({ id: m[1], name: name, users: r.users_count });
    });
    out.sort(function (a, b) {
      const ra = courseVariantRank(a.name), rb = courseVariantRank(b.name);
      return ra !== rb ? ra - rb : a.name.length - b.name.length;
    });
    return out.slice(0, 40);
  }
  async function adminSuperCourses(superId) {
    const html = await gmText(EDU_ADMIN + '/admin/super_users/' + superId + '?language=ru');
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    return subUsersFromSuper(html); // [{uid,email,phone,company}]
  }
  function txtNoTags(s) { return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
  async function adminCreateSuperUser(amoContactId) {
    const token = await adminCsrf();
    const res = await gmPostFollow(EDU_ADMIN + '/admin/super_users?language=ru', {
      authenticity_token: token, 'super_user[amo_contact_id]': amoContactId, commit: 'Create Super User'
    });
    if (res.status === 422 && /InvalidAuthenticityToken|CSRF/i.test(res.text)) throw new Error('CSRF');
    if (res.status >= 400 && res.status !== 422) throw new Error('админка ответила ' + res.status + ' при создании суперюзера');
    let m = (res.finalUrl || '').match(/\/admin\/super_users\/(\d+)(?:\?|$)/);
    if (m) return m[1];
    m = (res.text || '').match(/\/admin\/super_users\/(\d+)/);
    if (m) return m[1];
    // фолбэк: поиск по amo_contact_id
    const html = await gmText(EDU_ADMIN + '/admin/super_users?language=ru&q=' + encodeURIComponent(amoContactId));
    const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href*="/admin/super_users/"]');
    const mm = a && (a.getAttribute('href') || '').match(/super_users\/(\d+)/);
    if (mm) return mm[1];
    throw new Error('суперюзер вроде создан, но его id не нашла — открой админку и проверь');
  }
  // Прикрепить УЖЕ существующего платформенного юзера (осн. курс студента) к суперюзеру.
  // ⚠️ обязательный шаг ПЕРЕД добавлением нового курса: суперюзер не должен быть пустым.
  async function adminAttachExistingUser(superId, subUserId) {
    const token = await adminCsrf();
    const res = await gmPostFollow(EDU_ADMIN + '/admin/super_users/' + superId + '/add_existing_sub_user?language=ru', {
      authenticity_token: token, sub_user_id: subUserId, commit: 'Добавить'
    });
    if (res.status === 422 && /InvalidAuthenticityToken/i.test(res.text)) throw new Error('CSRF');
    if (res.status >= 500) {
      console.error('[eduson-helper] 500 при add_existing_sub_user:\n', String(res.text || '').slice(0, 2000));
      throw new Error('админка ответила ' + res.status + ' при прикреплении основного курса');
    }
    return res;
  }
  async function adminAddCourse(superId, d) {
    const token = await adminCsrf();
    const res = await gmPostFollow(EDU_ADMIN + '/admin/super_users/' + superId + '/create_sub_user?language=ru', {
      authenticity_token: token,
      company_id: d.companyId,
      'tracking_info[amo_contact_id]': d.amoContactId,
      'tracking_info[amo_lead_id]': d.amoLeadId,
      'tracking_info[roistat_id]': d.roistatId || '',
      commit: 'Создать и добавить'
    });
    if (res.status === 422 && /InvalidAuthenticityToken/i.test(res.text)) throw new Error('CSRF');
    if (res.status === 404) throw new Error('админка вернула 404 — не тот адрес суперюзера');
    if (res.status >= 500) {
      // выцепить суть ошибки Rails из тела 500 (заголовок / exception / текст)
      const raw = String(res.text || '');
      const h = (raw.match(/<h1[^>]*>([^<]{3,200})<\/h1>/i) || [])[1] || '';
      const exc = (raw.match(/(NoMethodError|ActiveRecord::[A-Za-z]+|ArgumentError|TypeError|NameError|PG::[A-Za-z]+|Mysql2::[A-Za-z]+|undefined method[^\n<"]{0,90}|nil:NilClass[^\n<"]{0,60})/i) || [])[1] || '';
      const title = (raw.match(/<title[^>]*>([^<]{3,120})<\/title>/i) || [])[1] || '';
      console.error('[eduson-helper] 500 от create_sub_user. Заголовок:', h || title, '| Exception:', exc, '\n--- тело ответа (первые 3000):\n', raw.slice(0, 3000));
      throw new Error('админка ответила ошибкой ' + res.status + (exc ? (': ' + exc.slice(0, 80)) : (h ? (': ' + h.slice(0, 80)) : '')));
    }
    const doc = new DOMParser().parseFromString(res.text || '', 'text/html');
    const fEl = doc.querySelector('.flash_div, .flash, .alert, .notice, .alert-success, .alert-danger, [class*="flash"]');
    let flash = fEl ? fEl.textContent : '';
    // при re-render формы с ошибками — собрать .field_with_errors / .invalid-feedback / список ошибок
    if (!flash) {
      const errs = [].slice.call(doc.querySelectorAll('.invalid-feedback, .error, .field_with_errors, #error_explanation li')).map(function (e) { return e.textContent; }).filter(Boolean);
      if (errs.length) flash = errs.join('; ');
    }
    return { status: res.status, finalUrl: res.finalUrl, flash: txtNoTags(flash).slice(0, 400), doc: doc };
  }
  // Найти существующий суперюзер по amo_contact_id (список super_users — плоский HTML, фильтруется q=)
  async function adminFindSuperUser(amoContactId) {
    if (!amoContactId) return '';
    try {
      const html = await gmText(EDU_ADMIN + '/admin/super_users?language=ru&q=' + encodeURIComponent(amoContactId));
      if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
      const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href*="/admin/super_users/"]');
      const m = a && (a.getAttribute('href') || '').match(/super_users\/(\d+)/);
      return m ? m[1] : '';
    } catch (e) { if (e.message === 'NOAUTH') throw e; return ''; }
  }

  // amo для выдачи курса: ВСЕ сделки карточки (куратор сам выбирает нужную из списка),
  // ВСЕ контакты сделок (бывает 2 — покупатель + коллега), roistat. → {leads[], contacts[], roistat, err}
  async function amoIdsForAddCourse() {
    const out = { leads: [], contacts: [], roistat: '', err: '', from: 'amo' };

    // ── ПРИОРИТЕТ: id из карточки студента в админке (блок tracking_info) ──
    // Так надёжнее: в amo бывает 2 успешных сделки, а в админке уже лежит нужный набор id.
    const admUid = (adminUserSuperIds().users || [])[0];
    if (admUid) {
      try {
        const t = await adminUserTracking(admUid);
        if (t && (t.contactId || t.leadId)) {
          out.from = 'admin'; out.admUid = admUid;
          if (t.contactId) out.contacts.push({ id: String(t.contactId), main: true, name: 'из админки' });
          if (t.leadId) out.leads.push({ id: String(t.leadId), name: 'сделка из карточки студента', won: true, fromCard: true, closedAt: 0 });
          out.roistat = t.roistat || '';
          return out;
        }
      } catch (e) { if (e.message === 'NOAUTH') { out.err = 'админка не пустила — открой www.eduson.tv/admin, войди'; return out; } }
    }

    // ── запасной путь: собрать из amo (у студента ещё нет карточки в админке) ──
    const cardMain = String(amoDealNum() || '').replace(/\D/g, '');
    const set = [];
    const push = function (n) { n = String(n || '').replace(/\D/g, ''); if (n.length >= 5 && set.indexOf(n) === -1) set.push(n); };
    document.querySelectorAll('a[href*="/leads/detail/"]').forEach(function (a) { const m = (a.href || '').match(/leads\/detail\/(\d+)/); if (m) push(m[1]); });
    push(cardMain);
    if (!set.length) { out.err = 'в карточке нет сделок amo'; return out; }
    const seenC = {};
    for (const id of set.slice(0, 8)) {
      try {
        const l = await gmFetch('https://eduson.amocrm.ru/api/v4/leads/' + id + '?with=contacts');
        if (!l || !l.id) continue;
        const won = l.status_id === 142 || (!!l.closed_at && l.status_id !== 143);
        out.leads.push({
          id: String(l.id),
          name: (l.name || ('сделка ' + l.id)).replace(/\s+/g, ' ').trim().slice(0, 44),
          fromCard: String(l.id) === cardMain,
          won: won,
          closedAt: l.closed_at || 0
        });
        (((l._embedded || {}).contacts) || []).forEach(function (c) { if (!seenC[c.id]) { seenC[c.id] = 1; out.contacts.push({ id: String(c.id), main: !!c.is_main, name: '' }); } });
        if (!out.roistat) {
          const rf = (l.custom_fields_values || []).find(function (f) { return (f.field_name || '') === 'Roistat'; });
          const rv = rf && rf.values && rf.values[0] && rf.values[0].value;
          if (rv != null && /^\d+$/.test(String(rv).trim())) out.roistat = String(rv).trim();
        }
      } catch (e) { if (e.message === 'NOAUTH') { out.err = 'amo не пустило — открой eduson.amocrm.ru, войди'; return out; } }
    }
    for (const c of out.contacts) {
      try { const cc = await gmFetch('https://eduson.amocrm.ru/api/v4/contacts/' + c.id); c.name = (cc && cc.name) ? String(cc.name).replace(/\s+/g, ' ').trim() : ''; } catch (e) {}
    }
    if (!out.leads.length && !out.err) out.err = 'сделки amo не прочитались';
    return out;
  }

  // amo_contact_id / amo_lead_id / roistat_id из карточки студента в АДМИНКЕ (блок tracking_info).
  // Это «канонические» id — те, что уже сработали для этого студента; в amo бывает путаница из 2 сделок.
  // ⚠️ страница /admin/users/<uid> тяжёлая (~1.3 МБ) — регуляркой по строке, без DOMParser.
  function gmTextSlow(url) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET', url: url, timeout: 90000,
        onload: function (res) {
          if (res.status === 200) resolve(res.responseText || '');
          else if (res.status === 401 || res.status === 403 || res.status === 0) reject(new Error('NOAUTH'));
          else reject(new Error('код ' + res.status));
        },
        onerror: function () { reject(new Error('сеть')); },
        ontimeout: function () { reject(new Error('долго не отвечает')); }
      });
    });
  }
  async function adminUserTracking(uid) {
    if (!uid) return null;
    const html = await gmTextSlow(EDU_ADMIN + '/admin/users/' + uid + '?language=ru');
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const grab = function (key) {
      const re = new RegExp('<th[^>]*>\\s*' + key + '\\s*</th>\\s*<td[^>]*>\\s*([^<]+?)\\s*</td>', 'i');
      const m = html.match(re);
      return m ? m[1].trim() : '';
    };
    const t = { contactId: grab('amo_contact_id'), leadId: grab('amo_lead_id'), roistat: grab('roistat_id') };
    if (!t.contactId && !t.leadId) return null; // блока tracking_info нет
    return t;
  }

  function renderAddCourse(body) {
    const lab = function (t, hint) {
      const d = elt('div', 'margin:12px 0 4px;');
      d.appendChild(elt('span', 'font-size:12px;font-weight:800;color:#1F2937;', t));
      if (hint) d.appendChild(elt('span', 'font-size:10px;font-weight:600;color:#94A3B8;', '  ' + hint));
      return d;
    };
    const inCss = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #CBD5E1;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;background:#fff;';
    const note = 'font-size:10px;color:#94A3B8;font-weight:600;margin-top:3px;';

    body.appendChild(elt('div', 'font-size:10.5px;color:#64748B;font-weight:700;line-height:1.4;', 'Выдаёт студенту курс в суперюзер (то же, что вручную в админке).'));
    const load = elt('div', 'font-size:11px;color:#9CA3AF;font-weight:700;margin-top:6px;', 'Читаю карточку студента в админке (страница тяжёлая, до минуты)…');
    body.appendChild(load);
    const form = elt('div', 'display:none;');
    body.appendChild(form);

    const cardIds = adminUserSuperIds();
    let superId = cardIds.supers[0] || '';
    let subs = [];
    const cardUid = cardIds.users[0] || ''; // существующий платформенный юзер студента (осн. курс)

    amoIdsForAddCourse().then(async function (amo) {
      // если суперюзера нет в карточке — поищем по контакту-покупателю (чтобы не плодить дубли)
      if (!superId) {
        const dc = ((amo.contacts || []).find(function (c) { return c.main; }) || (amo.contacts || [])[0] || {}).id || '';
        if (dc) { try { superId = await adminFindSuperUser(dc); } catch (e) { if (e.message === 'NOAUTH') throw e; } }
      }
      if (superId) { try { subs = await adminSuperCourses(superId); } catch (e) {} }
      load.style.display = 'none';
      form.style.display = 'block';
      build(amo);
    }).catch(function (e) {
      load.style.color = '#B45309';
      load.textContent = e.message === 'NOAUTH' ? '🙀 Нет входа в админку/amo. Открой их в соседних вкладках, войди, вернись.' : ('🙀 Не получилось прочитать данные: ' + (e.message || e));
    });

    function build(amo) {
      const cardName = (readUser().name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (amo.from === 'admin') form.appendChild(elt('div', note, 'ID берутся из карточки студента в админке (#' + amo.admUid + '). Можно поправить.'));

      // Amo Contact — из сделок; если 2+, выбор (по умолчанию — совпадающий с ФИО карточки, иначе main)
      form.appendChild(lab('Amo Contact ID', '— кто купил курс'));
      const cRows = (amo.contacts || []).map(function (c) { return { label: (c.name || 'контакт') + ' · ' + c.id, value: c.id }; });
      let cDefault = '';
      const byName = (amo.contacts || []).find(function (c) { return cardName && (c.name || '').toLowerCase().indexOf(cardName.split(' ')[0]) !== -1 && (c.name || '').toLowerCase().indexOf(cardName.split(' ')[1] || '') !== -1; });
      cDefault = (byName && byName.id) || ((amo.contacts.find(function (c) { return c.main; }) || amo.contacts[0] || {}).id) || '';
      const cCombo = combo(cRows.length ? cRows : [{ label: '—', value: '' }], 'ID контакта', cDefault);
      form.appendChild(cCombo.el);
      if (amo.contacts.length > 1) form.appendChild(elt('div', note, 'в сделке ' + amo.contacts.length + ' контакта — выбран покупатель, проверь'));

      // Amo Lead — все сделки карточки; по умолчанию последняя закрытая успешная (по ней шла покупка)
      form.appendChild(lab('Amo Lead ID', '— сделка, по которой была покупка'));
      const dt = function (ts) { if (!ts) return ''; const d = new Date(ts * 1000); return ' · ' + p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear(); };
      const lRows = (amo.leads || []).map(function (l) { return { label: l.name + (l.won ? ' ✓' : '') + dt(l.closedAt) + ' · ' + l.id, value: l.id }; });
      const wonLeads = (amo.leads || []).filter(function (l) { return l.won; }).sort(function (a, b) { return (b.closedAt || 0) - (a.closedAt || 0); });
      const lDefault = ((wonLeads[0] || amo.leads.find(function (l) { return l.fromCard; }) || amo.leads[0] || {}).id) || '';
      const lCombo = combo(lRows.length ? lRows : [{ label: '—', value: '' }], 'номер сделки', lDefault);
      form.appendChild(lCombo.el);
      if (amo.leads.length > 1) form.appendChild(elt('div', note, 'сделок несколько — «✓» = успешно закрытая. Выбрана последняя закрытая, проверь.'));

      form.appendChild(lab('Roistat ID', '— если нет, оставь пусто'));
      const rInp = elt('input', inCss); rInp.placeholder = 'по желанию'; rInp.value = amo.roistat || '';
      form.appendChild(rInp);
      if (amo.err) form.appendChild(elt('div', note.replace('#94A3B8', '#B45309'), amo.err + ' — впиши id вручную'));
      // адаптеры под старые имена
      const cInp = { get value() { return cCombo.value; }, focus: function () {} };
      const lInp = { get value() { return lCombo.value; }, focus: function () {} };

      // суперюзер
      const suBox = elt('div', 'margin-top:10px;font-size:10.5px;font-weight:700;border-radius:9px;padding:8px 10px;');
      const needAttach = (!subs.length);
      if (superId && !needAttach) {
        suBox.style.background = '#F0FDF4'; suBox.style.color = '#166534';
        suBox.textContent = 'Суперюзер #' + superId + ' · курсы: ' + subs.map(function (s) { return s.company || '?'; }).join(', ');
      } else {
        suBox.style.background = '#FFFBEB'; suBox.style.color = '#92400E';
        suBox.textContent = (superId ? ('Суперюзер #' + superId + ' пустой. ') : 'Суперюзера нет — создам его. ')
          + (cardUid ? ('Сначала прикреплю основной курс студента (юзер #' + cardUid + '), потом добавлю новый.') : '⚠️ платформенного юзера в карточке нет — основной курс придётся прикрепить вручную.');
      }
      form.appendChild(suBox);

      // поиск курса (или вставить ID / ссылку на компанию)
      form.appendChild(lab('Курс', '— название, ID или ссылка на компанию'));
      const qInp = elt('input', inCss); qInp.type = 'search'; qInp.placeholder = 'revit autodesk  ·  16023  ·  ссылка';
      form.appendChild(qInp);
      const hits = elt('div', 'margin-top:5px;max-height:160px;overflow:auto;border:1px solid #EEF2F5;border-radius:9px;display:none;');
      form.appendChild(hits);
      const chosen = elt('div', 'margin-top:6px;font-size:11px;font-weight:800;display:none;border-radius:9px;padding:8px 10px;background:#E0F2FE;color:#075985;');
      form.appendChild(chosen);
      let picked = null, qTimer = null;
      function pick(it) {
        picked = it;
        chosen.style.display = 'block';
        chosen.textContent = '✓ ' + it.name + '  ·  Company ID ' + it.id;
        hits.style.display = 'none';
        const dup = subs.find(function (s) { return docNorm(s.company) && (docNorm(s.company) === docNorm(it.name) || docNorm(it.name).indexOf(docNorm(s.company)) !== -1 || docNorm(s.company).indexOf(docNorm(it.name)) !== -1); });
        if (dup) { chosen.style.background = '#FEF3C7'; chosen.style.color = '#92400E'; chosen.textContent += '  ⚠️ у студента уже есть похожий курс: «' + dup.company + '»'; }
      }
      qInp.addEventListener('input', function () {
        clearTimeout(qTimer);
        const v = qInp.value.trim();
        // вставили ссылку/ID компании — берём напрямую
        const idm = v.match(/\/admin\/companies\/(\d+)/) || (/^\d{2,7}$/.test(v) ? [null, v] : null);
        if (idm) {
          hits.style.display = 'none';
          pick({ id: idm[1], name: 'Company ID ' + idm[1] });
          return;
        }
        if (v.length < 3) { hits.style.display = 'none'; return; }
        qTimer = setTimeout(function () {
          hits.innerHTML = ''; hits.style.display = 'block';
          hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#9CA3AF;font-weight:700;', 'ищу…'));
          adminCompanySearch(v).then(function (list) {
            hits.innerHTML = '';
            if (!list.length) { hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#9CA3AF;font-weight:700;', 'ничего не нашла')); return; }
            list.forEach(function (it) {
              const row = elt('div', 'padding:7px 10px;cursor:pointer;border-bottom:1px solid #F3F4F6;font-size:11.5px;font-weight:700;color:#111827;');
              row.textContent = it.name + '  · ' + it.id;
              row.onmouseenter = function () { row.style.background = '#F0F9FF'; };
              row.onmouseleave = function () { row.style.background = '#fff'; };
              row.onclick = function () { pick(it); };
              hits.appendChild(row);
            });
          }).catch(function (e) {
            hits.innerHTML = '';
            hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#B45309;font-weight:700;', e.message === 'NOAUTH' ? 'нет входа в админку' : ('ошибка: ' + e.message)));
          });
        }, 400);
      });

      const status = elt('div', 'font-size:11px;font-weight:700;line-height:1.45;margin-top:12px;white-space:pre-wrap;');
      const btn = elt('div', 'margin-top:10px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12.5px;padding:10px 0;border-radius:8px;cursor:pointer;', 'Выдать курс');
      form.appendChild(btn); form.appendChild(status);

      let busy = false;
      btn.onclick = async function () {
        if (busy) return;
        const contactId = cInp.value.trim(), leadId = lInp.value.trim(), roistatId = rInp.value.trim();
        if (!picked) { toast('Сначала выбери курс'); return; }
        if (!contactId) { toast('Нужен Amo Contact ID'); cInp.focus(); return; }
        if (!leadId) { toast('Нужен Amo Lead ID'); lInp.focus(); return; }

        const dup = subs.find(function (s) { return docNorm(s.company) && (docNorm(s.company) === docNorm(picked.name) || docNorm(picked.name).indexOf(docNorm(s.company)) !== -1 || docNorm(s.company).indexOf(docNorm(picked.name)) !== -1); });
        if (dup && !window.confirm('⚠️ У студента УЖЕ есть курс «' + dup.company + '», похоже на выбранный.\n\nВсё равно добавить «' + picked.name + '»?')) return;

        const steps = [];
        if (!superId) steps.push('создать суперюзер');
        if (!subs.length && cardUid) steps.push('прикрепить основной курс (юзер #' + cardUid + ')');
        steps.push('добавить «' + picked.name + '»');
        if (!window.confirm('Выдать курс?\n\nШаги: ' + steps.join(' → ') + '\n\nCompany ID ' + picked.id +
          '\nAmo Contact ' + contactId + ' · Lead ' + leadId + (roistatId ? (' · Roistat ' + roistatId) : ' · без Roistat'))) return;

        busy = true; btn.style.opacity = '.55'; btn.textContent = 'Выдаю…'; status.style.color = '#6B7280'; status.textContent = '';
        try {
          if (!superId) {
            status.textContent = 'Ищу суперюзер…';
            superId = await adminFindSuperUser(contactId);
            if (!superId) {
              status.textContent = 'Создаю суперюзер…';
              superId = await adminCreateSuperUser(contactId);
            }
            try { subs = await adminSuperCourses(superId); } catch (e) {}
          }
          // ⚠️ суперюзер не должен быть пустым: сначала прикрепляем ОСНОВНОЙ (уже зарегистрированный)
          // курс студента — его платформенного юзера из карточки, — и только потом добавляем новый.
          if (!subs.length && cardUid) {
            status.textContent = 'Прикрепляю основной курс студента…';
            await adminAttachExistingUser(superId, cardUid);
            try { subs = await adminSuperCourses(superId); } catch (e) {}
          }
          suBox.style.background = '#F0FDF4'; suBox.style.color = '#166534';
          suBox.textContent = 'Суперюзер #' + superId + (subs.length ? (' · курсы: ' + subs.map(function (s) { return s.company || '?'; }).join(', ')) : ' · пусто');
          if (!subs.length && !cardUid) {
            status.style.color = '#B45309';
            status.textContent = '🙀 Суперюзер пустой, а платформенного юзера студента в карточке нет. Прикрепи основной курс вручную в админке и повтори.';
            busy = false; btn.style.opacity = '1'; btn.textContent = 'Выдать курс';
            return;
          }
          status.textContent = 'Добавляю курс…';
          const res = await adminAddCourse(superId, { companyId: picked.id, amoContactId: contactId, amoLeadId: leadId, roistatId: roistatId });
          // перечитать курсы для проверки
          let after = [];
          try { after = await adminSuperCourses(superId); } catch (e) {}
          const nowHas = after.filter(function (s) { return docNorm(s.company) && (docNorm(s.company).indexOf(docNorm(picked.name)) !== -1 || docNorm(picked.name).indexOf(docNorm(s.company)) !== -1); }).length;
          const wasHas = subs.filter(function (s) { return docNorm(s.company) && (docNorm(s.company).indexOf(docNorm(picked.name)) !== -1 || docNorm(picked.name).indexOf(docNorm(s.company)) !== -1); }).length;
          subs = after.length ? after : subs;

          console.log('[eduson-helper] выдача курса:', { superId: superId, company: picked.id, status: res.status, flash: res.flash, wasHas: wasHas, nowHas: nowHas });
          if (res.flash) {
            status.style.color = /ошиб|error|exist|уже|not|нельзя|invalid|fail/i.test(res.flash) ? '#B45309' : '#16A34A';
            status.textContent = res.flash;
          } else if (nowHas > wasHas) {
            status.style.color = '#16A34A'; status.textContent = '😻 Курс добавлен.';
          } else if (nowHas === wasHas && wasHas > 0) {
            status.style.color = '#B45309'; status.textContent = 'Похоже, этот курс у студента уже был — новых записей не появилось.';
          } else {
            status.style.color = '#B45309'; status.textContent = 'Отправила, но в списке курсов изменений не вижу. Проверь в админке.';
          }
          const a = elt('a', 'display:inline-block;margin-top:6px;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть суперюзер в админке →');
          a.href = EDU_ADMIN + '/admin/super_users/' + superId + '?language=ru'; a.target = '_blank'; a.rel = 'noopener';
          status.appendChild(document.createElement('br')); status.appendChild(a);
          suBox.textContent = 'Суперюзер #' + superId + (subs.length ? (' · курсы: ' + subs.map(function (s) { return s.company || '?'; }).join(', ')) : '');
        } catch (e) {
          console.error('[eduson-helper] выдача курса:', e);
          status.style.color = '#DC2626';
          const msg = String(e.message || e);
          status.textContent = msg === 'NOAUTH' ? '🙀 Админка не пустила. Открой www.eduson.tv/admin в соседней вкладке, войди, вернись.'
            : msg === 'CSRF' ? '🙀 Токен админки протух. Обнови страницу OmniDesk (F5) и попробуй снова.'
            : /50\d/.test(msg) ? ('🙀 Админка не смогла (' + msg + ').\n⚠️ Суперюзер #' + (superId || '?') + ' создан пустым — НЕ удаляй его, при повторе Хэлпер добавит курс в него же.\nF12 → Console: там ЗАГОЛОВОК ошибки и тело ответа — пришли его целиком.')
            : ('🙀 Не получилось: ' + msg + '\n\nF12 → Console → пришли красные строки.');
        }
        busy = false; btn.style.opacity = '1'; btn.textContent = 'Выдать курс';
      };
    }
  }

  /* ---------- под-вкладка «Новый аккаунт» (акция 1+1: подарочный курс другому человеку) ----------
     Клиент дарит курс другому и присылает его ФИО / почту / телефон. Заводим пользователя платформы
     как «Add new user» в админке (www.eduson.tv/admin/users/new): ФИО, почта, телефон, пароль 123456,
     язык «Русский». ⚠️ Рецепт проверен вручную на тестах (899469): если сразу поставить нужный курс,
     у аккаунта НЕТ группы Default (= «вне назначения») и вход даёт «слишком много перенаправлений».
     Группу Default НОВОГО курса платформа выдаёт при СМЕНЕ Company через «Edit user». Поэтому:
     1) создаём с промежуточным курсом, 2) меняем Company на нужный, 3) проверяем, что аккаунт появился
     в списке курса (/admin/companies/<id>/users — там только те, кто уже в группе).
     Суперюзер не нужен (вход у тестового аккаунта без него работает). */
  const NEWACC_PASSWORD = '123456';
  const NEWACC_HOLDERS = ['17538', '16021']; // промежуточные курсы (Операционный директор / 1С: Бухгалтерия 8.3) — берём тот, что не равен целевому
  // Форма админки → пары имя→значение так, как отправил бы браузер (токен, скрытые поля, значения по умолчанию).
  function adminFormParams(html, mustHaveField) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const form = [].slice.call(doc.forms).find(function (f) { return f.querySelector('[name="' + mustHaveField + '"]'); });
    if (!form) throw new Error('не нашла форму в админке');
    const params = {};
    [].slice.call(form.elements).forEach(function (e) {
      if (!e.name || e.disabled || e.type === 'submit' || e.type === 'button' || e.type === 'file') return;
      if ((e.type === 'checkbox' || e.type === 'radio') && !e.checked) return;
      params[e.name] = e.value;
    });
    const sub = form.querySelector('[type="submit"][name="commit"]');
    if (sub) params.commit = sub.value;
    return { params: params, action: form.getAttribute('action') || '' };
  }
  function adminFormErrors(html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    // ⚠️ `.text-danger` не берём: так же оформлена красная ссылка «Удалить пользователя» на карточке — это не ошибка
    return [].slice.call(doc.querySelectorAll('.invalid-feedback, .help-block, #error_explanation li, .alert-danger'))
      .map(function (e) { return txtNoTags(e.textContent); }).filter(function (t, i, a) { return t && a.indexOf(t) === i; });
  }
  // Поиск пользователей в админке (q ищет и по почте): [{id,name,company}]
  async function adminFindUsersByQuery(q) {
    const html = await gmText(EDU_ADMIN + '/admin/users?language=ru&q=' + encodeURIComponent(q));
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [].slice.call(doc.querySelectorAll('table tbody tr')).map(function (tr) {
      const a = tr.querySelector('a[href*="/admin/users/"]');
      const m = a && (a.getAttribute('href') || '').match(/users\/(\d+)/);
      const td = tr.querySelectorAll('td');
      return { id: m ? m[1] : '', name: td[1] ? txtNoTags(td[1].textContent) : '', company: td[2] ? txtNoTags(td[2].textContent) : '' };
    }).filter(function (r) { return r.id; });
  }
  async function adminCreateUser(d) {
    const html = await gmTextSlow(EDU_ADMIN + '/admin/users/new?language=ru'); // тяжёлая: список из ~3800 курсов
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const f = adminFormParams(html, 'user[email]');
    const params = f.params;
    params['user[last_name]'] = d.last;
    params['user[first_name]'] = d.first;
    params['user[middle_name]'] = d.middle;
    params['user[email]'] = d.email;
    params['user[phone]'] = d.phone;
    params['user[password]'] = d.password;
    params['user[password_confirmation]'] = d.password;
    params['user[language]'] = 'ru';
    params['user[company_id]'] = d.companyId;
    const res = await gmPostFollow(EDU_ADMIN + '/admin/users?language=ru', params);
    if (res.status === 422 && /InvalidAuthenticityToken/i.test(res.text)) throw new Error('CSRF');
    if (res.status >= 500) throw new Error('админка ответила ошибкой ' + res.status);
    const m = (res.finalUrl || '').match(/\/admin\/users\/(\d+)(?:[?#]|$)/);
    if (m) return { id: m[1], flash: '' };
    const errs = adminFormErrors(res.text);
    if (errs.length) return { id: '', flash: errs.join('; ').slice(0, 400) };
    const found = await adminFindUsersByQuery(d.email).catch(function () { return []; });
    if (found.length) return { id: found[0].id, flash: '' };
    return { id: '', flash: 'админка не создала пользователя, причину не показала' };
  }
  // «Edit user»: сменить Company (пароль и остальное — как в форме, без изменений)
  async function adminSetUserCompany(uid, companyId) {
    const html = await gmTextSlow(EDU_ADMIN + '/admin/users/' + uid + '/edit?language=ru');
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const f = adminFormParams(html, 'user[email]');
    f.params['user[company_id]'] = String(companyId);
    const action = f.action.indexOf('http') === 0 ? f.action : (EDU_ADMIN + (f.action || ('/admin/users/' + uid + '?language=ru')));
    const res = await gmPostFollow(action, f.params);
    if (res.status === 422 && /InvalidAuthenticityToken/i.test(res.text)) throw new Error('CSRF');
    if (res.status >= 500) throw new Error('админка ответила ошибкой ' + res.status + ' при смене курса');
    // Успех = админка перешла на карточку пользователя. Провал = вернула форму редактирования обратно.
    const back = new DOMParser().parseFromString(res.text || '', 'text/html').querySelector('[name="user[email]"]');
    if (!back) return { errs: [] };
    const errs = adminFormErrors(res.text);
    return { errs: errs.length ? errs : ['форма вернулась без сохранения'] };
  }
  // Аккаунт есть в списке курса (там показываются только состоящие в группе) — значит, группа выдана
  async function adminUserInCompanyGroup(companyId, email, uid) {
    const html = await gmText(EDU_ADMIN + '/admin/companies/' + companyId + '/users?language=ru&q=' + encodeURIComponent(email));
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [].slice.call(doc.querySelectorAll('input[name$="[id]"]')).some(function (i) { return i.value === String(uid); });
  }

  // Черновик формы «Новый аккаунт» живёт в модуле (не в DOM), поэтому переживает сворачивание/
  // разворачивание панели — иначе введённые ФИО/почта/курс/ход создания терялись при закрытии панели
  // (closePanel полностью удаляет DOM панели, а заново открытая рисуется с нуля).
  var _newAccDraft = {
    last: '', first: '', middle: '', email: '', phone: '', password: NEWACC_PASSWORD,
    qText: '', picked: null, userId: '', moved: false, done: false, accEmail: ''
  };
  function renderNewAccount(body) {
    const lab = function (t, hint) {
      const d = elt('div', 'margin:10px 0 4px;');
      d.appendChild(elt('span', 'font-size:12px;font-weight:800;color:#1F2937;', t));
      if (hint) d.appendChild(elt('span', 'font-size:10px;font-weight:600;color:#94A3B8;', '  ' + hint));
      return d;
    };
    const inCss = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #CBD5E1;border-radius:9px;font:600 12px ' + FONT + ';color:#111827;background:#fff;';
    const mk = function (type, ph) { const i = elt('input', inCss); i.type = type; if (ph) i.placeholder = ph; return i; };

    body.appendChild(elt('div', 'font-size:10.5px;color:#64748B;font-weight:700;line-height:1.4;',
      'Регистрирует нового человека для подарочного курса: создаёт аккаунт и ставит курс так, чтобы платформа выдала ему группу (иначе вход не открывается).'));

    body.appendChild(lab('Фамилия', '— ФИО целиком можно вставить сюда, разложится само'));
    const lastI = mk('text', 'Иванова');
    lastI.value = _newAccDraft.last;
    body.appendChild(lastI);
    body.appendChild(lab('Имя'));
    const firstI = mk('text', 'Мария');
    firstI.value = _newAccDraft.first;
    body.appendChild(firstI);
    body.appendChild(lab('Отчество', '— если есть'));
    const midI = mk('text', 'Сергеевна');
    midI.value = _newAccDraft.middle;
    body.appendChild(midI);
    lastI.addEventListener('paste', function (ev) {
      const t = String((ev.clipboardData || window.clipboardData).getData('text') || '').trim().split(/\s+/);
      if (t.length < 2) return;
      ev.preventDefault();
      lastI.value = t[0]; firstI.value = t[1]; midI.value = t.slice(2).join(' ');
      _newAccDraft.last = lastI.value; _newAccDraft.first = firstI.value; _newAccDraft.middle = midI.value;
    });
    lastI.addEventListener('input', function () { _newAccDraft.last = lastI.value; });
    firstI.addEventListener('input', function () { _newAccDraft.first = firstI.value; });
    midI.addEventListener('input', function () { _newAccDraft.middle = midI.value; });

    body.appendChild(lab('Почта'));
    const emailI = mk('email', 'name@mail.ru');
    emailI.value = _newAccDraft.email;
    emailI.addEventListener('input', function () { _newAccDraft.email = emailI.value; });
    body.appendChild(emailI);
    body.appendChild(lab('Телефон'));
    const phoneI = mk('tel', '+7…');
    phoneI.value = _newAccDraft.phone;
    phoneI.addEventListener('input', function () { _newAccDraft.phone = phoneI.value; });
    body.appendChild(phoneI);
    body.appendChild(lab('Пароль', '— как обычно 123456'));
    const passI = mk('text');
    passI.value = _newAccDraft.password || NEWACC_PASSWORD;
    passI.addEventListener('input', function () { _newAccDraft.password = passI.value; });
    body.appendChild(passI);

    // курс (Company) — поиск по названию, как во вкладке «Добавить курс»
    body.appendChild(lab('Курс', '— название, ID или ссылка на компанию'));
    const qInp = mk('search', 'название курса  ·  16023  ·  ссылка');
    qInp.value = _newAccDraft.qText;
    body.appendChild(qInp);
    const hits = elt('div', 'margin-top:5px;max-height:160px;overflow:auto;border:1px solid #EEF2F5;border-radius:9px;display:none;');
    body.appendChild(hits);
    const chosen = elt('div', 'margin-top:6px;font-size:11px;font-weight:800;display:none;border-radius:9px;padding:8px 10px;background:#E0F2FE;color:#075985;');
    body.appendChild(chosen);
    let picked = null, qTimer = null;
    function pick(it) {
      picked = it;
      _newAccDraft.picked = it;
      chosen.style.display = 'block';
      chosen.textContent = '✓ ' + it.name + '  ·  Company ID ' + it.id;
      hits.style.display = 'none';
    }
    if (_newAccDraft.picked) pick(_newAccDraft.picked);
    qInp.addEventListener('input', function () {
      _newAccDraft.qText = qInp.value;
      clearTimeout(qTimer);
      const v = qInp.value.trim();
      const idm = v.match(/\/admin\/companies\/(\d+)/) || (/^\d{2,7}$/.test(v) ? [null, v] : null);
      if (idm) { hits.style.display = 'none'; pick({ id: idm[1], name: 'Company ID ' + idm[1] }); return; }
      if (v.length < 3) { hits.style.display = 'none'; return; }
      qTimer = setTimeout(function () {
        hits.innerHTML = ''; hits.style.display = 'block';
        hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#9CA3AF;font-weight:700;', 'ищу…'));
        adminCompanySearch(v).then(function (list) {
          hits.innerHTML = '';
          if (!list.length) { hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#9CA3AF;font-weight:700;', 'ничего не нашла')); return; }
          list.forEach(function (it) {
            const row = elt('div', 'padding:7px 10px;cursor:pointer;border-bottom:1px solid #F3F4F6;font-size:11.5px;font-weight:700;color:#111827;');
            row.textContent = it.name + '  · ' + it.id;
            row.onmouseenter = function () { row.style.background = '#F0F9FF'; };
            row.onmouseleave = function () { row.style.background = '#fff'; };
            row.onclick = function () { pick(it); };
            hits.appendChild(row);
          });
        }).catch(function (e) {
          hits.innerHTML = '';
          hits.appendChild(elt('div', 'padding:8px 10px;font-size:11px;color:#B45309;font-weight:700;', e.message === 'NOAUTH' ? 'нет входа в админку' : ('ошибка: ' + e.message)));
        });
      }, 400);
    });

    const status = elt('div', 'font-size:11px;font-weight:700;line-height:1.45;margin-top:12px;white-space:pre-wrap;');
    const btn = elt('div', 'margin-top:10px;text-align:center;background:' + ACC + ';color:#fff;font-weight:800;font-size:12.5px;padding:10px 0;border-radius:8px;cursor:pointer;', 'Создать аккаунт');
    body.appendChild(btn); body.appendChild(status);

    // Шаги: аккаунт → смена курса на нужный → проверка группы. Если что-то оборвалось, повторное нажатие
    // «Достроить» продолжает с того места, а не заводит нового человека. Ход тоже держим в _newAccDraft,
    // чтобы сворачивание панели посреди процесса не заставляло заводить дубль аккаунта.
    let busy = false, done = _newAccDraft.done, userId = _newAccDraft.userId, moved = _newAccDraft.moved, email = _newAccDraft.accEmail;
    if (done) {
      btn.style.opacity = '1'; btn.style.background = '#fff'; btn.style.color = ACC; btn.style.border = '1.5px solid ' + ACC_BD;
      btn.textContent = 'Создать ещё один';
      status.style.color = '#16A34A';
      status.textContent = '😻 Готово: аккаунт #' + userId + (picked ? (', курс «' + picked.name + '»') : '') + '.';
      const a0 = elt('a', 'display:inline-block;margin:6px 12px 0 0;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть аккаунт в админке →');
      a0.href = EDU_ADMIN + '/admin/users/' + userId + '?language=ru'; a0.target = '_blank'; a0.rel = 'noopener';
      status.appendChild(document.createElement('br')); status.appendChild(a0);
    } else if (userId) {
      btn.textContent = 'Достроить';
      status.style.color = '#6B7280';
      status.textContent = 'Аккаунт #' + userId + ' уже создан — жми «Достроить», лишнего не заведу.';
    }
    btn.onclick = async function () {
      if (busy) return;
      if (done) { _newAccDraft = { last: '', first: '', middle: '', email: '', phone: '', password: NEWACC_PASSWORD, qText: '', picked: null, userId: '', moved: false, done: false, accEmail: '' }; body.innerHTML = ''; renderNewAccount(body); return; } // «создать ещё один» — чистая форма
      const d = {
        last: lastI.value.trim(), first: firstI.value.trim(), middle: midI.value.trim(),
        email: emailI.value.trim().toLowerCase(), phone: phoneI.value.trim(), password: passI.value.trim()
      };
      if (!userId) {
        if (!d.last || !d.first) { toast('Впиши фамилию и имя'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { toast('Проверь почту — она выглядит неполной'); emailI.focus(); return; }
        if (!d.password) { toast('Впиши пароль'); return; }
      }
      if (!picked) { toast('Сначала выбери курс'); return; }
      const idleText = userId ? 'Достроить' : 'Создать аккаунт';
      busy = true; btn.style.opacity = '.55'; btn.textContent = 'Проверяю…'; status.style.color = '#6B7280'; status.textContent = '';
      try {
        if (!userId) {
          // не завести дубль: ищем уже существующие аккаунты по этой почте
          const same = await adminFindUsersByQuery(d.email).catch(function (e) { if (e.message === 'NOAUTH') throw e; return []; });
          if (same.length && !window.confirm('⚠️ В админке уже есть аккаунты по этой почте:\n\n'
            + same.slice(0, 5).map(function (s) { return '#' + s.id + ' · ' + s.name + ' · ' + s.company; }).join('\n')
            + '\n\nВсё равно создать новый?')) { busy = false; btn.style.opacity = '1'; btn.textContent = idleText; return; }

          const fio = [d.last, d.first, d.middle].filter(Boolean).join(' ');
          if (!window.confirm('Создать аккаунт?\n\n' + fio + '\nПочта: ' + d.email + '\nТелефон: ' + (d.phone || '—') + '\nПароль: ' + d.password
            + '\nКурс: ' + picked.name + ' (Company ID ' + picked.id + ')\n\nСоздам аккаунт, затем поставлю нужный курс — так платформа выдаст группу.')) { busy = false; btn.style.opacity = '1'; btn.textContent = idleText; return; }

          btn.textContent = 'Создаю…'; status.textContent = 'Создаю аккаунт…';
          const holder = NEWACC_HOLDERS.find(function (h) { return h !== String(picked.id); });
          const res = await adminCreateUser({ last: d.last, first: d.first, middle: d.middle, email: d.email, phone: d.phone, password: d.password, companyId: holder });
          if (!res.id) {
            status.style.color = '#B45309';
            status.textContent = '🙀 Админка не создала аккаунт: ' + res.flash;
            busy = false; btn.style.opacity = '1'; btn.textContent = idleText;
            return;
          }
          userId = res.id; email = d.email;
          _newAccDraft.userId = userId; _newAccDraft.accEmail = email;
        }
        btn.textContent = 'Ставлю курс…';
        if (!moved) {
          status.textContent = 'Ставлю нужный курс…';
          const r = await adminSetUserCompany(userId, picked.id);
          if (r.errs.length) throw new Error('админка не приняла смену курса: ' + r.errs.join('; ').slice(0, 200));
          moved = true;
          _newAccDraft.moved = true;
        }
        // проверка: аккаунт появился в списке курса (там только состоящие в группе)
        const inGroup = await adminUserInCompanyGroup(picked.id, email, userId).catch(function () { return null; });
        console.log('[eduson-helper] новый аккаунт:', { userId: userId, company: picked.id, inGroup: inGroup });
        if (inGroup) {
          status.style.color = '#16A34A';
          status.textContent = '😻 Готово: аккаунт #' + userId + ', курс «' + picked.name + '», группа Default выдана.';
        } else {
          status.style.color = '#B45309';
          status.textContent = inGroup === false
            ? ('🙀 Аккаунт #' + userId + ' создан и курс поставлен, но в списке курса его нет — значит, группа не выдалась. Не отдавай клиенту ссылку, открой карточку и проверь «Groups».')
            : ('Аккаунт #' + userId + ' создан, курс «' + picked.name + '» поставлен. Проверить группу не получилось — открой карточку и убедись, что в «Groups» стоит Default.');
        }
        const a = elt('a', 'display:inline-block;margin:6px 12px 0 0;font-size:11px;font-weight:800;color:' + ACC + ';text-decoration:none;', 'открыть аккаунт в админке →');
        a.href = EDU_ADMIN + '/admin/users/' + userId + '?language=ru'; a.target = '_blank'; a.rel = 'noopener';
        status.appendChild(document.createElement('br')); status.appendChild(a);
        done = true; _newAccDraft.done = true; busy = false; btn.style.opacity = '1'; btn.style.background = '#fff'; btn.style.color = ACC; btn.style.border = '1.5px solid ' + ACC_BD;
        btn.textContent = 'Создать ещё один';
      } catch (e) {
        console.error('[eduson-helper] новый аккаунт:', e);
        status.style.color = '#DC2626';
        const msg = String(e.message || e);
        const partial = userId ? ('\n\nАккаунт #' + userId + ' уже создан — нажми «Достроить», лишнего не заведу.') : '\n\nПрежде чем повторять — проверь в админке, не создался ли аккаунт (поиск по почте).';
        status.textContent = msg === 'NOAUTH' ? '🙀 Админка не пустила. Открой www.eduson.tv/admin в соседней вкладке, войди, вернись.' + partial
          : msg === 'CSRF' ? '🙀 Токен админки протух. Обнови страницу OmniDesk (F5) и попробуй снова.' + partial
          : ('🙀 Не получилось: ' + msg + partial + '\nF12 → Console → пришли красные строки.');
        busy = false; btn.style.opacity = '1'; btn.textContent = userId ? 'Достроить' : 'Создать аккаунт';
      }
    };
  }

  function renderLesson(body) {
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:6px;', 'Ссылка на урок'));
    const status = elt('div', 'font-size:11.5px;font-weight:700;color:#9CA3AF;', 'Ищу курс студента на платформе…');
    body.appendChild(status);
    const loadBar = miniBar(); loadBar.osc();
    body.appendChild(loadBar.el);

    const searchLabel = elt('div', fieldLabel, 'Название урока');
    searchLabel.style.display = 'none';
    const search = elt('input', inputCss);
    search.type = 'search';
    search.placeholder = 'напр. управление конфликтами';
    search.style.display = 'none';
    const listBox = elt('div', 'margin-top:4px;max-height:260px;overflow:auto;border:1px solid #EEF2F5;border-radius:9px;display:none;');
    body.appendChild(searchLabel); body.appendChild(search); body.appendChild(listBox);
    const hint = elt('div', 'margin-top:10px;font-size:10px;color:#9CA3AF;font-weight:600;line-height:1.5;', '');
    body.appendChild(hint);

    // строка статуса «поиск во вложенных уроках» + «стоп», и тонкая полоса под ней
    const scanLine = elt('div', 'display:none;margin-top:6px;font-size:10.5px;font-weight:700;color:' + ACC_DEEP + ';align-items:center;gap:8px;');
    const scanTxt = elt('span', 'flex:1;'); const scanStop = elt('span', 'cursor:pointer;color:#B91C1C;font-weight:800;', 'стоп');
    scanLine.appendChild(scanTxt); scanLine.appendChild(scanStop);
    const scanBar = miniBar(); scanBar.el.style.display = 'none';
    body.insertBefore(scanLine, listBox);
    body.insertBefore(scanBar.el, listBox);

    loadLessons().then(function (data) {
      loadBar.done(); setTimeout(function () { if (loadBar.el.parentNode) loadBar.el.remove(); }, 400);
      status.style.display = 'none';
      searchLabel.style.display = ''; search.style.display = '';
      if (data.note) { status.style.display = ''; status.style.color = '#B45309'; status.textContent = '🙀 ' + data.note; }

      // рабочий набор (можно переключать программу/аккаунт студента) — lessonCache не трогаем
      const cur = {
        domain: data.domain, lessons: data.lessons, planName: data.planName, planKey: data.planKey,
        deep: data.deep || [], deepDone: data.deepDone || {}
      };
      const setLabel = function () { searchLabel.textContent = 'Название урока · курс: ' + cur.planName + ' · уроков: ' + cur.lessons.length; };
      setLabel();

      let scanRun = 0, scanning = false, scanTerms = '';
      const scanDone = function () { return Object.keys(cur.deepDone).length >= cur.lessons.length; };
      const stopScan = function () { scanRun++; scanning = false; scanLine.style.display = 'none'; scanBar.el.style.display = 'none'; };
      scanStop.onclick = stopScan;

      // --- переключатель программы/аккаунта студента ---
      const loadDeepCache = function () {
        cur.deep = []; cur.deepDone = {};
        try {
          const gc = JSON.parse(GM_getValue('curator_lessons_' + cur.planKey) || 'null');
          if (gc && Date.now() - gc.ts < 14 * 864e5 && Array.isArray(gc.deep)) { cur.deep = gc.deep; cur.deepDone = gc.deepDone || {}; }
        } catch (e) { /* нет кэша */ }
      };
      const applyProg = function (p) {
        stopScan();
        cur.domain = p.domain; cur.lessons = p.lessons; cur.planName = p.planName; cur.planKey = p.planKey;
        loadDeepCache();
        setLabel(); search.value = ''; listBox.style.display = 'none'; listBox.innerHTML = '';
      };
      const progSubs = (data.subs || []);
      const progPlans = (data.plans || []);
      if (progSubs.length > 1 || progPlans.length > 1) {
        const pl = elt('div', 'margin:2px 0 8px;');
        pl.appendChild(elt('div', fieldLabel, 'Программа студента (в ней ищем уроки)'));
        const psel = elt('select', inputCss + 'padding:6px 8px;');
        const pnote = elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;margin-top:2px;', '');
        const opts = [];
        if (progSubs.length > 1) {
          progSubs.forEach(function (s) { opts.push({ v: 'a:' + s.uid, t: s.company || ('аккаунт ' + s.uid), def: s.uid === data.uid }); });
        } else {
          progPlans.forEach(function (p) { opts.push({ v: 'p:' + p.url, t: p.name, def: p.url === cur.planKey }); });
        }
        opts.forEach(function (o) { const e = elt('option', '', o.t); e.value = o.v; if (o.def) e.selected = true; psel.appendChild(e); });
        psel.onchange = function () {
          const v = psel.value;
          if (v.slice(0, 2) === 'p:') {
            const url = v.slice(2);
            if (_planLessons[url]) { applyProg({ domain: cur.domain, lessons: _planLessons[url], planName: (progPlans.find(function (p) { return p.url === url; }) || {}).name || cur.planName, planKey: url }); pnote.textContent = ''; return; }
            pnote.textContent = 'загружаю уроки программы…';
            lessonsForPlan(url).then(function (ls) { pnote.textContent = ''; applyProg({ domain: cur.domain, lessons: ls, planName: (progPlans.find(function (p) { return p.url === url; }) || {}).name || cur.planName, planKey: url }); })
              .catch(function () { pnote.textContent = 'не вышло загрузить'; });
          } else {
            const su = v.slice(2);
            if (su === data.uid) { applyProg({ domain: data.domain, lessons: data.lessons, planName: data.planName, planKey: data.planKey }); pnote.textContent = ''; return; }
            const hint = (progSubs.find(function (s) { return s.uid === su; }) || {}).company || '';
            if (_acctLessons[su]) { applyProg(_acctLessons[su]); pnote.textContent = 'курс: ' + _acctLessons[su].planName; return; }
            pnote.textContent = 'загружаю программу этого аккаунта… (до минуты)';
            accountLessons(su, hint).then(function (r) { pnote.textContent = 'курс: ' + r.planName; applyProg(r); })
              .catch(function (e) { pnote.textContent = 'не вышло: ' + ((e && e.message) || 'ошибка'); });
          }
        };
        pl.appendChild(psel); pl.appendChild(pnote);
        body.insertBefore(pl, searchLabel);
      }

      const nameDiv = function (name) { return elt('div', 'font-size:12px;font-weight:700;color:#111827;line-height:1.35;', name); };
      const urlDiv = function (url) { return elt('div', 'font-size:10px;color:#6B7280;font-weight:600;margin-top:2px;word-break:break-all;', url); };

      // Строка вложенной лекции (плоский результат глубокого поиска).
      const lessonRow = function (name, url, parent) {
        const wrap = elt('div', 'border-bottom:1px solid #F3F4F6;');
        const main = elt('div', 'padding:8px 11px;cursor:pointer;');
        main.appendChild(nameDiv(name));
        if (parent) main.appendChild(elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;margin-top:1px;', 'в уроке: ' + parent));
        main.appendChild(urlDiv(url));
        main.onclick = function () { copyText(url); toast('Ссылка на урок скопирована:\n' + name); wrap.style.background = '#DCFCE7'; stopScan(); };
        wrap.appendChild(main);
        return wrap;
      };

      // Строка урока верхнего уровня + кнопка «▾» раскрытия вложенных лекций.
      const courseRowWithExpand = function (l) {
        const url = cur.domain + '/ru/courses/' + l.id;
        const wrap = elt('div', 'border-bottom:1px solid #F3F4F6;');
        const row = elt('div', 'padding:8px 11px;display:flex;gap:8px;align-items:flex-start;');
        const main = elt('div', 'flex:1;min-width:0;cursor:pointer;');
        main.appendChild(nameDiv(l.name));
        main.appendChild(urlDiv(url));
        main.onclick = function () { copyText(url); toast('Ссылка на урок скопирована:\n' + l.name); wrap.style.background = '#DCFCE7'; stopScan(); };
        const exp = elt('div', 'flex:0 0 auto;cursor:pointer;font-size:11px;font-weight:800;color:' + ACC + ';padding:2px 7px;border:1px solid ' + ACC_BD + ';border-radius:8px;line-height:1.4;', '▾');
        exp.title = 'вложенные уроки';
        const sub = elt('div', 'display:none;padding:2px 11px 8px 20px;');
        exp.onclick = function () {
          if (sub.style.display === 'block') { sub.style.display = 'none'; exp.textContent = '▾'; return; }
          sub.style.display = 'block'; exp.textContent = '…';
          fetchCourseLectures(cur.domain, l.id).then(function (arr) {
            exp.textContent = '▴'; sub.innerHTML = '';
            if (!arr.length) { sub.appendChild(elt('div', 'font-size:10.5px;color:#9CA3AF;font-weight:600;padding:4px 0;', 'вложенных уроков нет — бери ссылку выше')); return; }
            arr.forEach(function (lc) {
              const lu = cur.domain + lc.path;
              const sr = elt('div', 'padding:6px 0;cursor:pointer;border-top:1px solid #F3F4F6;');
              sr.appendChild(elt('div', 'font-size:11.5px;font-weight:700;color:#111827;line-height:1.3;', lc.name));
              sr.appendChild(elt('div', 'font-size:9.5px;color:#6B7280;font-weight:600;margin-top:1px;word-break:break-all;', lu));
              sr.onclick = function () { copyText(lu); toast('Ссылка на урок скопирована:\n' + lc.name); sr.style.background = '#DCFCE7'; };
              sub.appendChild(sr);
            });
          }).catch(function () { exp.textContent = '▾'; sub.style.display = 'none'; toast('Не удалось открыть вложенные уроки'); });
        };
        row.appendChild(main); row.appendChild(exp);
        wrap.appendChild(row); wrap.appendChild(sub);
        return wrap;
      };

      let curTerms = [];
      const matchName = function (name) { const hay = docNorm(name); return curTerms.every(function (t) { return hay.indexOf(t) !== -1; }); };

      let drawT = 0;
      function draw() {
        curTerms = docNorm(search.value).split(' ').filter(Boolean);
        listBox.innerHTML = '';
        if (!curTerms.length) { listBox.style.display = 'none'; stopScan(); return; }
        const courseHits = cur.lessons.filter(function (l) { return matchName(l.name); }).slice(0, 40);
        const lectHits = cur.deep.filter(function (x) { return matchName(x.name); }).slice(0, 40);
        courseHits.forEach(function (l) { listBox.appendChild(courseRowWithExpand(l)); });
        lectHits.forEach(function (x) { listBox.appendChild(lessonRow(x.name, x.url, x.parent)); });
        if (!courseHits.length && !lectHits.length) {
          listBox.appendChild(elt('div', 'padding:9px 11px;font-size:11.5px;color:#9CA3AF;font-weight:700;line-height:1.5;',
            scanDone() ? 'Ничего не найдено.' : 'Пока не нашла — ищу внутри уроков…'));
        }
        listBox.style.display = 'block';
        maybeScan();
      }
      const scheduleDraw = function () { clearTimeout(drawT); drawT = setTimeout(draw, 120); };
      search.addEventListener('input', function () { clearTimeout(drawT); drawT = setTimeout(draw, 200); });

      // Подгружаем страницы уроков и вытаскиваем вложенные лекции — по мере необходимости.
      // Приоритет: уроки, чьё название совпадает со словом запроса, — первыми. Останавливаемся,
      // когда куратор кликнул результат / нажал «стоп» / всё проверено / прошло 45 сек.
      function maybeScan() {
        const key = curTerms.join(' ');
        if (scanDone() || !curTerms.length) return;
        if (scanning && key === scanTerms) return;
        const pending = cur.lessons.filter(function (l) { return !cur.deepDone[l.id]; });
        if (!pending.length) return;
        scanTerms = key;
        pending.sort(function (a, b) {
          const am = curTerms.some(function (t) { return docNorm(a.name).indexOf(t) !== -1; }) ? 0 : 1;
          const bm = curTerms.some(function (t) { return docNorm(b.name).indexOf(t) !== -1; }) ? 0 : 1;
          return am - bm;
        });
        startScan(pending);
      }
      function startScan(queue) {
        scanning = true;
        const myRun = ++scanRun;
        const t0 = Date.now();
        const total = cur.lessons.length;
        scanLine.style.display = 'flex'; scanBar.el.style.display = 'block';
        const tickUI = function () {
          const d = Object.keys(cur.deepDone).length;
          scanTxt.textContent = 'ищу во вложенных уроках… ' + d + ' / ' + total;
          scanBar.set(d, total);
        };
        tickUI();
        let n = 0;
        const worker = function () {
          if (myRun !== scanRun || Date.now() - t0 > 45000) return Promise.resolve();
          const l = queue.shift();
          if (!l) return Promise.resolve();
          if (cur.deepDone[l.id]) return worker();
          return fetchCourseLectures(cur.domain, l.id).then(function (arr) {
            cur.deepDone[l.id] = 1;
            let hit = false;
            arr.forEach(function (lc) {
              const u = cur.domain + lc.path;
              if (cur.deep.some(function (x) { return x.url === u; })) return;
              cur.deep.push({ name: lc.name, url: u, parent: l.name });
              if (matchName(lc.name)) hit = true;
            });
            if (hit) scheduleDraw();
          }).catch(function () { cur.deepDone[l.id] = 1; }).then(function () {
            if (++n % 3 === 0) tickUI();
            return worker();
          });
        };
        const ws = [];
        for (let i = 0; i < 15; i++) ws.push(worker());
        Promise.all(ws).then(function () {
          // сохраняем накопленный индекс в GM (даже частичный — на след. раз продолжим)
          try { GM_setValue('curator_lessons_' + cur.planKey, JSON.stringify({ ts: Date.now(), deep: cur.deep, deepDone: cur.deepDone })); } catch (e) {}
          if (myRun !== scanRun) return;
          scanning = false;
          tickUI();
          if (scanDone()) { scanBar.done(); scanTxt.textContent = 'проверила все уроки курса'; }
          setTimeout(function () { if (!scanning) { scanLine.style.display = 'none'; scanBar.el.style.display = 'none'; } }, 1400);
        });
      }

      hint.textContent = 'Печатай название урока или имя спикера. Скрипт сам заглядывает внутрь уроков и показывает совпадения по мере нахождения — кликни нужное или нажми «стоп». «▾» — раскрыть вложенные лекции урока. Работает, пока ты залогинена в www.eduson.tv.' +
        ((data.subs || []).length > 1 ? ' У студента несколько программ — переключай в списке выше.' : '');
    }).catch(function (e) {
      loadBar.fail();
      status.style.color = '#B45309';
      status.textContent = (e && e.message === 'NOAUTH')
        ? 'Не пустило на www.eduson.tv. Открой админку в соседней вкладке, войди и открой панель заново.'
        : '🙀 Не получилось: ' + ((e && e.message) || 'ошибка') + '.';
    });
  }

  /* ==================== ВКЛАДКА «ПРОГРЕСС_80» — БЫСТРЫЙ НАБОР ====================
     Студент прислал СКРИНШОТ ошибки с названием курса (реже — ссылку). Прогресс завис
     (обычно на ~80%). Куратор выбирает курс по названию и завершает его студенту из
     обращения — тем же запросом, что кнопка «Завершить курс» в админке
     (POST /admin/users/<uid>/create_course_diploma, course_id=<id>).
     «Гибрид»: 3 кнопки на частые типы (🎁 анкета-подарок · 💼 «Работа мечты» · 📊 презентации)
     + поиск. Раскрытый список = ТОЛЬКО курсы из COURSE_LIB (выгрузка Натальи), по частоте
     обращений, «избранное» за кнопками — в конец. При вводе поиск дополнительно находит курс,
     которого НЕТ в списке, — по верхнеуровневым курсам ВЫБРАННОЙ программы студента (селектор
     программ; по умолчанию — программа из графы «Курс» карточки; в супере бывает несколько).
     Внизу — запасное поле «вставить ссылку/ID». Студент/токен — resolveStudentUid + fetchAdminMeta.
     🎁 разрешается: список курсов студента из прогретой вкладки «Урок» (lessonCache) →
     курс с «Заполните анкету»; иначе домен из lessonCache → GIFT_MAP по программе. */

  // ID → название. c: 'career' / 'present' — за кнопкой-блоком (в поиске всегда в конце);
  // 'other' — в поиске. f = число обращений за 2 мес (выгрузка Натальи 01.09.2026); f>=2 → бейдж
  // «частый». Порядок в списке: по f вниз. Добавлять новые строки сюда.
  const COURSE_LIB = [
    // career — блок «Работа мечты» (кнопка 💼), по частоте обращений
    { id: 5581, n: 'Как принять оффер и начать работать', c: 'career', f: 5 },
    { id: 5554, n: 'Как получить работу мечты', c: 'career', f: 4 },
    { id: 5557, n: 'Как составить резюме', c: 'career', f: 4 },
    { id: 5556, n: 'Как успешно пройти ассессмент', c: 'career', f: 3 },
    { id: 5553, n: 'Как составить сопроводительное письмо и портфолио', c: 'career', f: 3 },
    { id: 5552, n: 'Как активно участвовать в собеседовании', c: 'career', f: 0 },
    // presentations (кнопка 📊)
    { id: 4289, n: 'Как создать структуру презентации', c: 'present', f: 1 },
    { id: 4350, n: 'Как сделать заголовки в презентации', c: 'present', f: 1 },
    { id: 4446, n: 'Как оформить текст в презентации', c: 'present', f: 1 },
    { id: 4527, n: 'Как оформить изображения в презентации', c: 'present', f: 1 },
    { id: 4210, n: 'Как работать с текстом в PowerPoint', c: 'present', f: 1 },
    // прочие курсы (поиск) — по убыванию частоты
    { id: 3879, n: 'Как вовлечь сотрудников: кейсы Blizzard и Riot Games', c: 'other', f: 5 },
    { id: 3428, n: 'Как проанализировать проблемную ситуацию для принятия решения', c: 'other', f: 3 },
    { id: 13192, n: 'Как работать с формами и таблицами в HTML', c: 'other', f: 3 },
    { id: 17552, n: 'Саммари «Идеальный руководитель» (И. Адизес)', c: 'other', f: 2 },
    { id: 5022, n: 'Тайм-менеджмент: диаграмма Ганта в Excel', c: 'other', f: 2 },
    { id: 4833, n: 'Серия курсов по русскому языку', c: 'other', f: 1 },
    { id: 11052, n: 'Практический кейс: сформируйте рейтинг заказов', c: 'other', f: 1 },
    { id: 11273, n: 'Практический кейс: введение в маркетинг, каналы и аналитика', c: 'other', f: 1 },
    { id: 12252, n: 'Практический кейс: как обсудить перенос сроков с заказчиком', c: 'other', f: 1 },
    { id: 11791, n: 'Практический кейс: SCRUM и Kanban', c: 'other', f: 1 },
    { id: 16287, n: 'Какие навыки добавить в резюме после модуля «Как проектировать интеграции»', c: 'other', f: 1 },
    { id: 21298, n: 'Анатомия промпта — от сырого к рабочему', c: 'other', f: 1 },
    { id: 21122, n: 'Как писать и редактировать тексты с Алисой', c: 'other', f: 1 },
    { id: 17839, n: 'Как работают нейросети', c: 'other', f: 1 },
    { id: 4547, n: 'Как правильно давать обратную связь', c: 'other', f: 1 },
    { id: 4514, n: 'Как сформировать эффективную команду', c: 'other', f: 1 },
    { id: 6380, n: 'Как общаться на IT-темы на английском', c: 'other', f: 1 },
    { id: 13844, n: 'Как инвесторы оценивают проекты', c: 'other', f: 1 },
    { id: 15923, n: 'Как учесть когнитивную архитектуру при создании программы', c: 'other', f: 1 },
    { id: 16161, n: 'Как организовать операционные процессы и персонал в ресторане', c: 'other', f: 1 },
    { id: 21140, n: 'Как добавить карточку товара на OZON', c: 'other', f: 1 },
    { id: 11259, n: 'Тест. Финансовый результат', c: 'other', f: 1 },
    { id: 8308, n: 'Тест: повышение мотивации и вовлечения сотрудников через обучение', c: 'other', f: 1 },
    // в выгрузке за 2 мес не встречались — оставлены для поиска
    { id: 5145, n: 'Тайм-менеджмент: метод автофокуса', c: 'other', f: 0 },
    { id: 12711, n: 'Как использовать LinkedIn для построения карьеры', c: 'other', f: 0 },
    { id: 7378, n: 'Саммари «Пиши, сокращай» (М. Ильяхов)', c: 'other', f: 0 },
    { id: 58, n: 'Как построить команду мечты', c: 'other', f: 0 },
    { id: 111, n: 'Подход Адизеса: эффективные стили менеджмента', c: 'other', f: 0 }
  ];
  const GIFT_NAME = 'Заполните анкету, чтобы получить подарок';
  // домен программы (subdomain без .eduson.tv) → ID курса-анкеты. Дополняется по мере.
  const GIFT_MAP = {
    'academy-neural-networks-in-practice': 18585,
    'academy-neural-networks-pro': 18586,
    'academy-graphic-designer': 18781,
    'ai-designer': 18582,
    'academy-interior-designer': 18783,
    'interior-designer-self': 18784,
    'academy-ai-for-lawyers': 19877,
    'academy-marketing-director': 20834,
    'product-marketing-manager': 20889
  };

  // Курс-анкета студента: сперва из прогретого списка курсов (вкладка «Урок»),
  // потом по домену программы (карта). Возвращает {id,name} | null.
  async function resolveGiftCourse() {
    const cid = (location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || '';
    const tryCache = function () {
      if (!lessonCache || lessonCache.caseId !== cid) return null;
      if (lessonCache.lessons) {
        const hit = lessonCache.lessons.find(function (l) { return /заполните анкету|получить подар/i.test(l.name || ''); });
        if (hit) return { id: hit.id, name: hit.name };
      }
      const m = (lessonCache.domain || '').match(/^https?:\/\/([\w-]+)\.eduson\.tv/);
      if (m && GIFT_MAP[m[1]]) return { id: GIFT_MAP[m[1]], name: GIFT_NAME };
      return null;
    };
    let g = tryCache();
    if (g) return g;
    try { await loadLessons(); } catch (e) { /* не вышло — вернём null */ }
    return tryCache();
  }

  // Из текста достаём ID курсов: и из ссылок /ru/courses/<id>, и голые числа (по одному в строке).
  function parseCourseIds(text) {
    const out = [];
    const push = function (id) { id = String(id || '').trim(); if (id && out.indexOf(id) === -1) out.push(id); };
    let m, re = /\/courses\/(\d{1,7})/g;
    while ((m = re.exec(text || ''))) push(m[1]);
    // голое число — только если ВСЯ строка это число (чтобы не хватать «завис на 80%», prescription_id и пр.)
    String(text || '').split(/\n+/).forEach(function (ln) {
      const t = ln.trim();
      if (/^\d{2,7}$/.test(t)) push(t);
    });
    return out;
  }

  // POST формы админки. redirect:'manual' — НЕ тянем огромную (~1.3 МБ) страницу-редирект,
  // берём только сам факт «запрос принят». Статус 0 = opaque-redirect (успех Rails).
  // Возвращает {ok} / {noauth} / {csrf} / {maybe} (ушло, но подтверждения нет) / {ok:false,code}.
  function gmPostForm(url, params) {
    const data = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
    return new Promise(function (resolve) {
      GM_xmlhttpRequest({
        method: 'POST', url: url, timeout: 15000, redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        data: data,
        onload: function (res) {
          const s = res.status;
          if (s === 401 || s === 403) resolve({ noauth: true });
          else if (s === 422) resolve({ csrf: true });
          else if (s === 0 || (s >= 200 && s < 400)) resolve({ ok: true, code: s });
          else resolve({ ok: false, code: s });
        },
        // при redirect:'manual' некоторые сборки VM отдают редирект как ошибку — считаем «ушло»
        onerror: function () { resolve({ maybe: true }); },
        ontimeout: function () { resolve({ maybe: true }); }
      });
    });
  }

  // Лёгкая страница ради CSRF-токена (сессионный — годится для любой формы админки) и ФИО студента.
  async function fetchAdminMeta(uid) {
    const html = await gmText(EDU_ADMIN + '/admin/users/' + uid + '/careers?language=ru');
    if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
    const tok = (html.match(/name="csrf-token"\s+content="([^"]+)"/) ||
                 html.match(/content="([^"]+)"\s+name="csrf-token"/) || [])[1] || '';
    let name = '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const bc = doc.querySelector('.breadcrumb');
    if (bc) name = bc.textContent.replace(/\s+/g, ' ').replace(/^.*\bHome\b\s*\/\s*/i, '').trim();
    if (!name) name = ((html.replace(/<[^>]+>/g, ' ').match(/Home\s*\/\s*([^<\n\/]{2,60}?)\s{2,}/) || [])[1] || '').trim();
    return { token: tok, studentName: name };
  }

  // Название курса по id — /admin/courses/<id> (h1, ~126 КБ). '' если не вышло.
  function fetchCourseName(id) {
    return gmText(EDU_ADMIN + '/admin/courses/' + id + '?language=ru').then(function (html) {
      const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      return m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '';
    }).catch(function () { return ''; });
  }

  // uid обучающегося в админке Эдюсон под поле «Курс» карточки (см. resolveStudentAccount).
  async function resolveStudentUid() { return (await resolveStudentAccount()).uid; }

  // Список верхнеуровневых курсов конкретной программы студента (страница плана → [{id,name}]).
  // Кэш по URL плана — переключение программы во вкладке «Прогресс_80» не качает одно и то же дважды.
  const _planLessons = {};
  function lessonsForPlan(planUrl) {
    if (_planLessons[planUrl]) return Promise.resolve(_planLessons[planUrl]);
    return gmText(planUrl).then(function (html) {
      if (looksLikeAdminLogin(html)) throw new Error('NOAUTH');
      const ls = lessonsFromPlan(html);
      _planLessons[planUrl] = ls;
      return ls;
    });
  }

  function renderProgress80(body) {
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:4px;', 'Подтянуть прогресс по урокам'));
    body.appendChild(elt('div', 'font-size:10px;color:#6B7280;font-weight:600;line-height:1.45;margin-bottom:6px;',
      'Выбери курс по названию со скриншота студента. Курс завершится студенту из обращения — прогресс станет 100%.'));

    const status = elt('div', 'font-size:11.5px;font-weight:700;color:#9CA3AF;', 'Ищу студента в админке…');
    body.appendChild(status);
    const bar = miniBar(); bar.osc(); body.appendChild(bar.el);
    const main = elt('div', '');
    body.appendChild(main);

    let uid = '', token = '', student = '', acctUid = '', subs = [];

    resolveStudentAccount().then(function (a) { uid = a.uid; acctUid = a.uid; subs = a.subs || []; return fetchAdminMeta(a.uid); }).then(function (meta) {
      bar.done(); setTimeout(function () { if (bar.el.parentNode) bar.el.remove(); }, 400);
      status.style.display = 'none';
      token = meta.token; student = meta.studentName || readUser().name || '?';
      if (!token) { main.appendChild(elt('div', 'font-size:11.5px;color:#B45309;font-weight:700;', 'Не нашла токен в админке — открой админку в соседней вкладке, войди, и открой панель заново.')); return; }
      buildUI();
    }).catch(function (e) {
      bar.fail(); status.style.display = ''; status.style.color = '#B45309';
      status.textContent = (e && e.message === 'NOAUTH')
        ? 'Не пустило на www.eduson.tv. Открой админку в соседней вкладке, войди и попробуй снова.'
        : '🙀 Не получилось: ' + ((e && e.message) || 'ошибка') + '.';
    });

    /* ---------- отправка ---------- */
    // На какой суб-аккаунт слать завершение курса из блока/списка. career-курсы («Работа мечты»)
    // и презентации живут на ОТДЕЛЬНОМ бонусном аккаунте студента, не на аккаунте из графы «Курс».
    function acctForCat(cat) {
      if (!subs || subs.length < 2) return acctUid || uid;
      const pat = cat === 'career' ? /трудоустройств|получить работу|работу мечты|карьер/i
                : cat === 'present' ? /презентац/i : null;
      if (pat) { const s = subs.find(function (x) { return pat.test(x.company || ''); }); if (s) return s.uid; }
      return acctUid || uid;
    }
    // возвращает промис (для последовательного завершения блока). noLog=true — не записывать в рейтинг уроков
    // (блоки «Работа мечты»/«Презентации» и анкета-подарок — это не «подтяжка» отдельного урока)
    function doComplete(logEl, id, name, targetUid, noLog) {
      const tu = targetUid || acctUid || uid;
      const line = elt('div', 'color:#6B7280;font-weight:700;', '… ' + id + (name ? (' «' + name + '»') : '') + ' — отправляю');
      logEl.appendChild(line);
      return gmPostForm(EDU_ADMIN + '/admin/users/' + tu + '/create_course_diploma?language=ru', {
        authenticity_token: token, course_id: id, commit: 'Завершить курс'
      }).then(function (r) {
        if (r.noauth) { line.textContent = '✗ ' + id + ' — не пустило в админку'; line.style.color = '#B91C1C'; }
        else if (r.csrf) { line.textContent = '✗ ' + id + ' — токен устарел, открой панель заново'; line.style.color = '#B91C1C'; }
        else if (r.ok || r.maybe) { line.textContent = '✓ ' + id + (name ? (' «' + name + '»') : '') + ' — завершено'; line.style.color = '#16A34A'; toast('Курс завершён'); if (!noLog) { try { progLogSend(id, name); } catch (e) { /* рейтинг не критичен */ } } }
        else { line.textContent = '✗ ' + id + ' — не отправилось (код ' + (r.code || '?') + ')'; line.style.color = '#B91C1C'; }
        return r;
      });
    }
    // блок курсов — ПО ОЧЕРЕДИ (параллельный залп даёт 500 от админки)
    function completeSeq(logEl, items, targetUid) {
      let i = 0;
      const step = function () {
        if (i >= items.length) { logEl.appendChild(elt('div', 'color:#6B7280;font-weight:800;margin-top:2px;', 'Готово: ' + items.length)); return; }
        const x = items[i++];
        doComplete(logEl, x.id, x.n, targetUid, true).then(function () { setTimeout(step, 400); });
      };
      step();
    }

    const S = {
      stu: 'font-size:12.5px;font-weight:800;color:#111827;margin-bottom:1px;',
      sid: 'font-size:10px;color:#9CA3AF;font-weight:700;margin-bottom:8px;',
      qbtn: 'display:flex;align-items:center;gap:8px;padding:7px 10px;border:1.5px solid ' + ACC_BD + ';border-radius:9px;cursor:pointer;font-size:11.5px;font-weight:800;color:#0F172A;background:#fff;',
      or: 'font-size:9.5px;font-weight:700;color:#9CA3AF;margin:9px 0 2px;',
      list: 'margin-top:5px;max-height:170px;overflow-y:auto;border:1px solid #EEF2F5;border-radius:9px;',
      row: 'padding:6px 10px;border-bottom:1px solid #F3F4F6;cursor:pointer;font-size:11px;font-weight:700;color:#111827;line-height:1.3;',
      back: 'font-size:10.5px;font-weight:800;color:' + ACC + ';cursor:pointer;margin:2px 0 4px;',
      go: 'margin-top:9px;text-align:center;cursor:pointer;font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;background:#16A34A;color:#fff;',
      log: 'margin-top:8px;font-size:10.5px;font-weight:700;line-height:1.6;white-space:pre-wrap;max-height:150px;overflow-y:auto;',
      more: 'font-size:10px;font-weight:800;color:#9CA3AF;cursor:pointer;margin-top:9px;'
    };

    function buildUI() {
      main.innerHTML = '';
      main.appendChild(elt('div', S.stu, 'Студент: ' + student));
      const sidEl = elt('div', S.sid, 'ID в админке ' + uid + ' · проверь, что это тот студент');
      main.appendChild(sidEl);
      const setSid = function () { sidEl.textContent = 'ID в админке ' + (acctUid || uid) + ' · проверь, что это тот студент'; };

      const log = elt('div', S.log);

      // 3 кнопки
      const box = elt('div', 'display:flex;flex-direction:column;gap:5px;margin-top:2px;');
      const mkQ = function (em, label, small, fn) {
        const b = elt('div', S.qbtn);
        b.appendChild(elt('span', 'font-size:13px;flex:0 0 auto;', em));
        b.appendChild(elt('span', 'flex:1;', label));
        if (small) b.appendChild(elt('span', 'font-size:9px;font-weight:800;color:#9CA3AF;', small));
        b.onmouseenter = function () { b.style.background = '#F0F9FF'; };
        b.onmouseleave = function () { b.style.background = '#fff'; };
        b.onclick = fn;
        return b;
      };
      box.appendChild(mkQ('🎁', 'Анкета-подарок', '1 клик', function () {
        log.appendChild(elt('div', 'color:#6B7280;font-weight:700;', '🎁 ищу курс-анкету у студента…'));
        resolveGiftCourse().then(function (g) {
          if (g && g.id) doComplete(log, g.id, g.name || GIFT_NAME, undefined, true);
          else log.appendChild(elt('div', 'color:#B45309;font-weight:700;',
            'Не нашла анкету автоматически. Открой вкладку «Урок» (прогреется) и попробуй снова, либо вставь ссылку ниже.'));
        });
      }));
      box.appendChild(mkQ('💼', 'Блок «Работа мечты»', '6', function () { blockView('career', 'Блок «Работа мечты»'); }));
      box.appendChild(mkQ('📊', 'Презентации', '5', function () { blockView('present', 'Презентации'); }));
      main.appendChild(box);

      // библиотека: дедуп по id; курсы за кнопками (career/present) — всегда в конце («избранное»)
      const btnCat = { career: 1, present: 1 };
      const seen = {};
      const lib = COURSE_LIB.filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; })
        .map(function (x) { return { id: x.id, n: x.n, f: x.f || 0, inBtn: !!btnCat[x.c], cat: x.c }; });

      // выбор программы студента: по умолчанию — та, что в графе «Курс» карточки; можно
      // переключить (в супер-юзере бывает несколько). Поиск «нет в списке» идёт по выбранной.
      const planWrap = elt('div', 'margin:9px 0 2px;');
      main.appendChild(planWrap);

      // поиск — список = только курсы Натальи; при вводе находит и курс НЕ из списка
      // (по верхнеуровневым курсам ВЫБРАННОЙ программы студента — как вкладка «Урок»).
      main.appendChild(elt('div', S.or, '…или найди курс по названию с экрана студента:'));
      const search = elt('input', inputCss + 'padding:7px 10px;');
      search.type = 'search'; search.placeholder = 'название курса с экрана…';
      const list = elt('div', S.list);
      main.appendChild(search); main.appendChild(list);

      // курсы ВЫБРАННОЙ программы (источник для совпадений «нет в списке»); в сам список не идут
      let stuCourses = [];
      const setStu = function (lessons) {
        stuCourses = (lessons || []).filter(function (l) { return !seen[l.id]; })
          .map(function (l) { return { id: l.id, n: l.name, stu: true }; });
        drawList();
      };

      loadLessons().then(function (d) {
        if (d.planKey && !_planLessons[d.planKey]) _planLessons[d.planKey] = d.lessons || [];
        setStu(d.lessons);
        if ((d.subs || []).length) subs = d.subs;
        const dsubs = subs || [];
        const plans = d.plans || [];
        const note = elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;margin-top:2px;', '');

        if (dsubs.length > 1) {
          // у студента несколько программ = РАЗНЫХ аккаунтов (осн. + бонусные). Переключаем аккаунт:
          // меняется и поиск «нет в списке», и куда уходит «завершить курс».
          planWrap.appendChild(elt('div', fieldLabel, 'Программа студента'));
          const sel = elt('select', inputCss + 'padding:6px 8px;');
          dsubs.forEach(function (s) {
            const o = elt('option', '', s.company || ('аккаунт ' + s.uid)); o.value = s.uid;
            if (s.uid === d.uid) o.selected = true;
            sel.appendChild(o);
          });
          note.textContent = d.planName ? ('курс: ' + d.planName) : '';
          sel.onchange = function () {
            const su = sel.value; acctUid = su; setSid();
            if (su === d.uid) { setStu(_planLessons[d.planKey] || d.lessons); note.textContent = d.planName ? ('курс: ' + d.planName) : ''; return; }
            if (_acctLessons[su]) { setStu(_acctLessons[su].lessons); note.textContent = 'курс: ' + _acctLessons[su].planName; return; }
            note.textContent = 'загружаю курсы этой программы… (может занять до минуты)';
            accountLessons(su, readCourse()).then(function (r) { note.textContent = 'курс: ' + r.planName; setStu(r.lessons); })
              .catch(function (e) { note.textContent = 'не вышло: ' + ((e && e.message) || 'ошибка') + ' — используй поле со ссылкой ниже'; });
          };
          planWrap.appendChild(sel); planWrap.appendChild(note);
        } else if (plans.length > 1) {
          // один аккаунт, но несколько учебных планов — переключаем план
          planWrap.appendChild(elt('div', fieldLabel, 'Программа студента (для поиска курса не из списка)'));
          const sel = elt('select', inputCss + 'padding:6px 8px;');
          plans.forEach(function (p) {
            const o = elt('option', '', p.name); o.value = p.url;
            if (p.url === d.planKey) o.selected = true;
            sel.appendChild(o);
          });
          sel.onchange = function () {
            const u2 = sel.value;
            if (_planLessons[u2]) { setStu(_planLessons[u2]); note.textContent = ''; return; }
            note.textContent = 'загружаю курсы программы…';
            lessonsForPlan(u2).then(function (ls) { note.textContent = ''; setStu(ls); })
              .catch(function () { note.textContent = 'не вышло загрузить эту программу'; });
          };
          planWrap.appendChild(sel); planWrap.appendChild(note);
        } else if (d.planName) {
          planWrap.appendChild(elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;', 'Программа студента: ' + d.planName));
        }
      }).catch(function () {});

      // порядок в списке: обычные курсы по частоте запросов, «избранное» за кнопками — в конец.
      // Рейтинг по подтяжкам ВСЕХ кураторов (таблица «Прогресс»): чаще подтягиваемые — выше; числа не показываем.
      let learnedMap = _progRating.map || {};
      const cnt = function (id) { return (learnedMap[id] && learnedMap[id].c) || 0; };
      const rank = function (x) { return x.inBtn ? 2 : 1; };
      const score = function (x) { return (x.f || 0) + cnt(x.id); };
      const sortRows = function (arr) {
        return arr.slice().sort(function (a, b) { return rank(a) - rank(b) || (score(b) - score(a)) || a.n.localeCompare(b.n); });
      };

      const courseRow = function (x) {
        const r = elt('div', S.row);
        // метки «нет в списке» больше нет (21.09, по просьбе Натальи) — остаётся только «частый»
        if (x.f >= 2 || cnt(x.id) >= 3) { const b = elt('span', 'float:right;font-size:8.5px;font-weight:800;color:#15803D;background:#E9F6EE;border-radius:5px;padding:1px 5px;', 'частый'); r.appendChild(b); }
        r.appendChild(document.createTextNode(x.n));
        r.appendChild(elt('div', 'font-size:9.5px;color:#6B7280;font-weight:600;', x.id === '__gift' ? 'найду нужный' : String(x.id)));
        r.onclick = function () {
          if (x.id === '__gift') {
            log.appendChild(elt('div', 'color:#6B7280;font-weight:700;', '🎁 ищу курс-анкету у студента…'));
            resolveGiftCourse().then(function (g) {
              if (g && g.id) doComplete(log, g.id, g.name || GIFT_NAME, undefined, true);
              else log.appendChild(elt('div', 'color:#B45309;font-weight:700;', 'Не нашла анкету — открой вкладку «Урок» (прогреется) и попробуй снова, либо вставь ссылку ниже.'));
            });
          } else doComplete(log, x.id, x.n, x.stu ? acctUid : acctForCat(x.cat));
        };
        return r;
      };

      const drawList = function () {
        const q = docNorm(search.value.trim());
        let rows;
        if (!q) {
          // раскрытый список: курсы из списка Натальи + уроки программы студента, по которым уже была подтяжка (рейтинг)
          rows = sortRows(lib.concat(stuCourses.filter(function (x) { return cnt(x.id) > 0; })));
        } else {
          const w = q.split(/\s+/).filter(Boolean);
          const m = function (name) { const h = docNorm(name); return w.every(function (t) { return h.indexOf(t) !== -1; }); };
          const libHit = sortRows(lib.filter(function (x) { return m(x.n); }));
          const inLib = {}; libHit.forEach(function (x) { inLib[x.id] = 1; });
          // курс, которого НЕТ в списке — из выбранной программы студента
          const stuHit = stuCourses.filter(function (x) { return !inLib[x.id] && m(x.n); })
            .sort(function (a, b) { return (cnt(b.id) - cnt(a.id)) || a.n.localeCompare(b.n); });
          rows = libHit.concat(stuHit);
          if (m(GIFT_NAME)) rows.unshift({ id: '__gift', n: GIFT_NAME, f: 1 });
        }
        list.innerHTML = '';
        if (!rows.length) { list.appendChild(elt('div', 'padding:10px;font-size:10.5px;color:#9CA3AF;font-weight:700;text-align:center;', 'не нашла — проверь написание или вставь ссылку ниже')); return; }
        rows.slice(0, 80).forEach(function (x) { list.appendChild(courseRow(x)); });
      };
      search.addEventListener('input', drawList);
      drawList();
      // рейтинг подтягивается из таблицы в фоне; список перерисуется, когда придёт (не мешает, если таблица недоступна)
      progRatingLoad().then(function (m) { learnedMap = m || {}; if (!search.value.trim()) drawList(); }).catch(function () {});

      // запасное: вставить ссылку/ID — по просьбе Натальи открыто сразу
      const more = elt('div', S.more, '▾ вставить ссылку или ID');
      const moreBox = elt('div', 'display:block;margin-top:5px;');
      more.onclick = function () {
        const open = moreBox.style.display !== 'none';
        moreBox.style.display = open ? 'none' : 'block';
        more.textContent = (open ? '▸' : '▾') + ' вставить ссылку или ID';
      };
      const fbTa = elt('textarea', inputCss + 'min-height:48px;resize:vertical;');
      fbTa.placeholder = 'https://…/ru/courses/12345?...  или  12345, по одному в строке';
      const fbGo = elt('div', S.go, 'Завершить');
      fbGo.onclick = function () {
        const ids = parseCourseIds(fbTa.value);
        if (!ids.length) { toast('Не нашла ссылку на курс или ID'); return; }
        ids.forEach(function (id) {
          const hit = COURSE_LIB.find(function (c) { return String(c.id) === String(id); }) || {};
          doComplete(log, id, hit.n || '', hit.c ? acctForCat(hit.c) : acctUid, !!hit.c);
        });
      };
      moreBox.appendChild(fbTa); moreBox.appendChild(fbGo);
      main.appendChild(more); main.appendChild(moreBox);
      main.appendChild(log);
    }

    function blockView(cat, ttl) {
      main.innerHTML = '';
      const back = elt('div', S.back, '‹ назад'); back.onclick = buildUI;
      main.appendChild(back);
      main.appendChild(elt('div', S.stu, ttl));
      const tu = acctForCat(cat);
      const acctName = (subs.find(function (s) { return s.uid === tu; }) || {}).company || '';
      main.appendChild(elt('div', S.sid, student + ' · завершится на аккаунте ' + tu + (acctName ? (' («' + acctName + '»)') : '')));
      if (subs.length > 1 && !(subs.find(function (s) { return s.uid === tu; }) || {}).company) {
        main.appendChild(elt('div', 'font-size:9.5px;color:#B45309;font-weight:700;margin-bottom:6px;', 'Не нашла у студента отдельный аккаунт под этот блок — завершаю на текущем. Если будут ошибки 500 — курсов этого блока у студента может не быть.'));
      }
      const log = elt('div', S.log);
      const rows = COURSE_LIB.filter(function (x) { return x.c === cat; });
      const list = elt('div', S.list);
      rows.forEach(function (x) { const r = elt('div', S.row, x.n); r.onclick = function () { doComplete(log, x.id, x.n, tu, true); }; list.appendChild(r); });
      main.appendChild(list);
      const all = elt('div', S.go, 'Завершить весь блок (' + rows.length + ')');
      all.onclick = function () { all.style.pointerEvents = 'none'; all.style.opacity = '.6'; completeSeq(log, rows, tu); };
      main.appendChild(all);
      main.appendChild(log);
    }
  }

  /* ==================== ВКЛАДКА «БЛОК» — завершить сразу разделами ====================
     Отдельная от «Прогресс 80» вкладка (не встраиваем внутрь неё, чтобы та осталась
     короткой): для случаев, когда нужно подтянуть прогресс сразу очень многим урокам —
     Наталья: «бывало больше 50 шт подтягивали». Показывает разделы курса ВЫБРАННОЙ
     программы студента (как в «Прогресс 80»/«Урок»); отмечаешь один или несколько —
     завершаются ВСЕ уроки внутри них одним запуском (последовательно, чтобы не словить
     500 от админки). Студент/токен — тот же путь, что у «Прогресс 80»
     (resolveStudentAccount + fetchAdminMeta), т.к. отправка тем же create_course_diploma. */
  function renderProgressBlock(body) {
    body.appendChild(elt('div', 'font-weight:800;font-size:13px;margin-bottom:4px;', 'Завершить разделы курса'));
    body.appendChild(elt('div', 'font-size:10px;color:#6B7280;font-weight:600;line-height:1.45;margin-bottom:6px;',
      'Для больших батчей: отмечаешь разделы курса — завершатся все уроки внутри, один за другим.'));

    const status = elt('div', 'font-size:11.5px;font-weight:700;color:#9CA3AF;', 'Ищу студента в админке…');
    body.appendChild(status);
    const bar = miniBar(); bar.osc(); body.appendChild(bar.el);
    const main = elt('div', '');
    body.appendChild(main);

    let uid = '', token = '', student = '', acctUid = '', subs = [];

    function doComplete(logEl, id, name, targetUid) {
      const tu = targetUid || acctUid || uid;
      const line = elt('div', 'color:#6B7280;font-weight:700;', '… ' + id + (name ? (' «' + name + '»') : '') + ' — отправляю');
      logEl.appendChild(line);
      return gmPostForm(EDU_ADMIN + '/admin/users/' + tu + '/create_course_diploma?language=ru', {
        authenticity_token: token, course_id: id, commit: 'Завершить курс'
      }).then(function (r) {
        if (r.noauth) { line.textContent = '✗ ' + id + ' — не пустило в админку'; line.style.color = '#B91C1C'; }
        else if (r.csrf) { line.textContent = '✗ ' + id + ' — токен устарел, открой панель заново'; line.style.color = '#B91C1C'; }
        else if (r.ok || r.maybe) { line.textContent = '✓ ' + id + (name ? (' «' + name + '»') : '') + ' — завершено'; line.style.color = '#16A34A'; }
        else { line.textContent = '✗ ' + id + ' — не отправилось (код ' + (r.code || '?') + ')'; line.style.color = '#B91C1C'; }
        return r;
      });
    }
    function completeSeq(logEl, items) {
      let i = 0;
      const step = function () {
        if (i >= items.length) { logEl.appendChild(elt('div', 'color:#6B7280;font-weight:800;margin-top:2px;', 'Готово: ' + items.length)); toast('Готово: ' + items.length + ' урок(ов)'); return; }
        const x = items[i++];
        doComplete(logEl, x.id, x.n).then(function () { setTimeout(step, 400); });
      };
      step();
    }

    resolveStudentAccount().then(function (a) { uid = a.uid; acctUid = a.uid; subs = a.subs || []; return fetchAdminMeta(a.uid); }).then(function (meta) {
      bar.done(); setTimeout(function () { if (bar.el.parentNode) bar.el.remove(); }, 400);
      status.style.display = 'none';
      token = meta.token; student = meta.studentName || readUser().name || '?';
      if (!token) { main.appendChild(elt('div', 'font-size:11.5px;color:#B45309;font-weight:700;', 'Не нашла токен в админке — открой админку в соседней вкладке, войди, и открой панель заново.')); return; }
      buildUI();
    }).catch(function (e) {
      bar.fail(); status.style.display = ''; status.style.color = '#B45309';
      status.textContent = (e && e.message === 'NOAUTH')
        ? 'Не пустило на www.eduson.tv. Открой админку в соседней вкладке, войди и попробуй снова.'
        : '🙀 Не получилось: ' + ((e && e.message) || 'ошибка') + '.';
    });

    function buildUI() {
      main.appendChild(elt('div', 'font-size:12.5px;font-weight:800;color:#111827;margin-bottom:1px;', 'Студент: ' + student));
      const sidEl = elt('div', 'font-size:10px;color:#9CA3AF;font-weight:700;margin-bottom:8px;', 'ID в админке ' + uid + ' · проверь, что это тот студент');
      main.appendChild(sidEl);
      const setSid = function () { sidEl.textContent = 'ID в админке ' + (acctUid || uid) + ' · проверь, что это тот студент'; };

      // выбор программы студента — так же, как в «Прогресс 80»: несколько аккаунтов
      // (осн. + бонусные) или несколько учебных планов на одном аккаунте.
      const planWrap = elt('div', 'margin:2px 0 8px;');
      main.appendChild(planWrap);

      const note = elt('div', 'font-size:11px;color:#9CA3AF;font-weight:700;', 'Загружаю разделы курса…');
      const secBox = elt('div', 'margin-top:5px;max-height:230px;overflow-y:auto;border:1px solid #EEF2F5;border-radius:9px;display:none;');
      const secGo = elt('div', 'margin-top:9px;text-align:center;cursor:pointer;font-weight:800;font-size:11.5px;padding:8px 0;border-radius:8px;background:#16A34A;color:#fff;display:none;', 'Завершить отмеченные разделы');
      const log = elt('div', 'margin-top:8px;font-size:10.5px;font-weight:700;line-height:1.6;white-space:pre-wrap;max-height:150px;overflow-y:auto;');
      main.appendChild(note); main.appendChild(secBox); main.appendChild(secGo); main.appendChild(log);

      let stuSections = [];
      const rowCss = 'padding:6px 10px;border-bottom:1px solid #F3F4F6;cursor:pointer;font-size:11px;font-weight:700;color:#111827;line-height:1.3;display:flex;align-items:center;gap:7px;';
      const drawSections = function () {
        const has = stuSections.length > 1 || (stuSections.length === 1 && stuSections[0].name !== 'Без раздела');
        note.textContent = has ? 'Отметь один или несколько разделов:' : 'В этом курсе разделов не нашла — раздели вручную ссылками во вкладке «Урок».';
        secBox.style.display = has ? '' : 'none';
        secGo.style.display = has ? '' : 'none';
        secBox.innerHTML = '';
        stuSections.forEach(function (sec, i) {
          const row = elt('label', rowCss);
          const cb = elt('input', ''); cb.type = 'checkbox'; cb.dataset.idx = String(i);
          row.appendChild(cb);
          row.appendChild(document.createTextNode(sec.name + ' (' + sec.items.length + ')'));
          secBox.appendChild(row);
        });
      };
      const applyLessons = function (lessons) {
        const bySec = {}, order = [];
        (lessons || []).forEach(function (l) {
          const sec = l.section || 'Без раздела';
          if (!bySec[sec]) { bySec[sec] = []; order.push(sec); }
          bySec[sec].push({ id: l.id, n: l.name });
        });
        stuSections = order.map(function (nm) { return { name: nm, items: bySec[nm] }; });
        drawSections();
      };
      secGo.onclick = function () {
        const idxs = Array.prototype.slice.call(secBox.querySelectorAll('input:checked')).map(function (c) { return Number(c.dataset.idx); });
        if (!idxs.length) { toast('Отметь хотя бы один раздел'); return; }
        const items = [];
        idxs.forEach(function (i) { items.push.apply(items, stuSections[i].items); });
        if (!window.confirm('Завершить ' + items.length + ' урок(ов) из ' + idxs.length + ' раздел(ов) для «' + student + '»?')) return;
        secGo.style.pointerEvents = 'none'; secGo.style.opacity = '.6';
        completeSeq(log, items);
      };

      loadLessons().then(function (d) {
        if (d.planKey && !_planLessons[d.planKey]) _planLessons[d.planKey] = d.lessons || [];
        applyLessons(d.lessons);
        if ((d.subs || []).length) subs = d.subs;
        const dsubs = subs || [];
        const plans = d.plans || [];
        const pnote = elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;margin-top:2px;', '');

        if (dsubs.length > 1) {
          // несколько программ = РАЗНЫХ аккаунтов (осн. + бонусные). Переключаем аккаунт —
          // меняются и разделы, и куда уходит «завершить курс».
          planWrap.appendChild(elt('div', fieldLabel, 'Программа студента'));
          const sel = elt('select', inputCss + 'padding:6px 8px;');
          dsubs.forEach(function (s) {
            const o = elt('option', '', s.company || ('аккаунт ' + s.uid)); o.value = s.uid;
            if (s.uid === d.uid) o.selected = true;
            sel.appendChild(o);
          });
          pnote.textContent = d.planName ? ('курс: ' + d.planName) : '';
          sel.onchange = function () {
            const su = sel.value; acctUid = su; setSid();
            if (su === d.uid) { applyLessons(_planLessons[d.planKey] || d.lessons); pnote.textContent = d.planName ? ('курс: ' + d.planName) : ''; return; }
            if (_acctLessons[su]) { applyLessons(_acctLessons[su].lessons); pnote.textContent = 'курс: ' + _acctLessons[su].planName; return; }
            pnote.textContent = 'загружаю курсы этой программы… (может занять до минуты)';
            accountLessons(su, readCourse()).then(function (r) { pnote.textContent = 'курс: ' + r.planName; applyLessons(r.lessons); })
              .catch(function (e) { pnote.textContent = 'не вышло: ' + ((e && e.message) || 'ошибка'); });
          };
          planWrap.appendChild(sel); planWrap.appendChild(pnote);
        } else if (plans.length > 1) {
          // один аккаунт, но несколько учебных планов — переключаем план
          planWrap.appendChild(elt('div', fieldLabel, 'Программа студента'));
          const sel = elt('select', inputCss + 'padding:6px 8px;');
          plans.forEach(function (p) {
            const o = elt('option', '', p.name); o.value = p.url;
            if (p.url === d.planKey) o.selected = true;
            sel.appendChild(o);
          });
          sel.onchange = function () {
            const u2 = sel.value;
            if (_planLessons[u2]) { applyLessons(_planLessons[u2]); pnote.textContent = ''; return; }
            pnote.textContent = 'загружаю курсы программы…';
            lessonsForPlan(u2).then(function (ls) { pnote.textContent = ''; applyLessons(ls); })
              .catch(function () { pnote.textContent = 'не вышло загрузить эту программу'; });
          };
          planWrap.appendChild(sel); planWrap.appendChild(pnote);
        } else if (d.planName) {
          planWrap.appendChild(elt('div', 'font-size:9.5px;color:#9CA3AF;font-weight:700;', 'Программа студента: ' + d.planName));
        }
      }).catch(function () { note.textContent = 'Не получилось загрузить программу студента — попробуй открыть панель заново.'; });
    }
  }

  /* ==================== КНОПКА В ШАПКЕ ==================== */
  // Кот в коробке. Рамку коробки рисует САМА кнопка (CSS border, 1:1 как у 🔑/🧲) — здесь только
  // «начинка»: линия-клапан + две синие полоски скотча, плюс спрятанные кот и хвост с бантом.
  // При открытии Хэлпера кот выпрыгивает, хвост поднимается и виляет.
  // Конверт «Синий» (сплошной голубой, белая складка). Пока на табло есть послание (класс hp-mail на кнопке),
  // он торчит из коробки слева от хвоста; когда кот выглядывает (наведение / открытая панель) — «подскок» и
  // падение вниз, когда кот прячется — конверт возвращается. Всё на CSS-анимациях (CATBOX_CSS).
  const ENV_SHAPE = '<path d="M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10z" fill="#0284C7" stroke="#0284C7" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<path d="M3 7l9 6l9 -6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  const envGroup = function (cls) {
    return '<g class="' + cls + '" transform="translate(80 42)"><g class="hp-an"><g transform="rotate(-10) scale(4.8) translate(-12 -12)">' + ENV_SHAPE + '</g></g></g>';
  };
  const BTN_SVG = '<svg class="hp-catbox" viewBox="0 -128 200 278" xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:50%;bottom:-2px;transform:translateX(-50%);width:44px;height:65px;overflow:visible">' +
    '<defs><clipPath id="hpccl"><rect x="-260" y="-720" width="720" height="766"/></clipPath></defs>' +
    '<g clip-path="url(#hpccl)">' +
    '<g class="hp-tail"><g class="hp-wag">' +
    '<path d="M178 52 C 182 28, 196 22, 200 12 C 204 -8, 196 -24, 178 -24 C 164 -24, 162 -10, 176 -12" fill="none" stroke="#5F6368" stroke-width="12" stroke-linecap="round"/>' +
    '<g transform="rotate(12 200 8)"><path d="M200 8 L177 -8 Q 170 8 177 24 Z" fill="#0284C7"/><path d="M200 8 L223 -8 Q 230 8 223 24 Z" fill="#0284C7"/><ellipse cx="200" cy="8" rx="6" ry="9" fill="#0369A1"/></g>' +
    '</g></g>' +
    '<g class="hp-cat"><g transform="translate(20 54) scale(0.80)">' +
    '<ellipse cx="100" cy="-60" rx="42" ry="35" fill="#fff"/>' +
    '<g transform="translate(-47,-135) scale(0.386)"><g transform="translate(0,720) scale(0.1,-0.1)" fill="#5F6368">' +
    '<path d="M2654 6546 c-96 -23 -165 -83 -211 -181 l-28 -60 -2 -705 c-1 -455 -6 -735 -13 -790 -6 -47 -10 -123 -8 -169 l3 -83 126 -2 126 -1 0 100 c0 118 12 186 58 317 132 377 405 689 685 782 115 38 186 46 421 46 288 0 386 -17 542 -97 168 -85 370 -309 491 -546 93 -182 136 -343 136 -504 l0 -98 125 0 124 0 6 50 c3 28 1 95 -6 150 -8 64 -14 358 -18 820 -6 702 -7 721 -27 771 -45 109 -119 174 -230 201 -85 21 -174 8 -244 -35 -26 -16 -164 -127 -308 -247 l-260 -217 -336 0 -335 0 -263 219 c-311 259 -314 261 -381 279 -62 16 -105 16 -173 0z m327 -423 l211 -176 -35 -17 c-59 -29 -172 -109 -236 -166 -54 -50 -171 -182 -228 -259 l-22 -30 -1 393 c0 379 1 393 20 412 44 44 65 32 291 -157z m1949 157 c19 -19 20 -33 20 -401 0 -213 -4 -379 -9 -377 -5 2 -35 37 -68 78 -120 151 -301 308 -404 350 -16 7 -29 18 -27 25 2 7 93 88 203 179 169 141 204 166 232 166 20 0 41 -8 53 -20z"/>' +
    '</g></g>' +
    '<circle cx="84" cy="-61" r="7" fill="#0284C7"/><circle cx="116" cy="-61" r="7" fill="#0284C7"/>' +
    '<path d="M94 -49 q6 -7 12 0 q4 9 -6 12 q-10 -3 -6 -12z" fill="#0284C7"/>' +
    '</g></g>' +
    envGroup('hp-envin') +      // конверт ВНУТРИ clip-группы: обрезан по линии-клапану — «торчит из коробки»
    '</g>' +
    '<g class="hp-box">' +
    '<path d="M40 46 h120" stroke="#6B7280" stroke-width="6" stroke-linecap="round"/>' +
    '<rect x="108" y="92" width="42" height="11" rx="5.5" fill="#0284C7"/><rect x="108" y="111" width="42" height="11" rx="5.5" fill="#0284C7"/>' +
    '</g></svg>';

  const CATBOX_CSS =
    '#curator-tools-btn,#eduson-hdr-btns,#curator-hdr{overflow:visible !important}' +
    '#curator-tools-btn .hp-cat{transform:translateY(150px);transition:transform .68s cubic-bezier(.22,1,.36,1)}' +
    '#curator-tools-btn .hp-tail{transform:translate(-29px,10px);transition:transform .68s cubic-bezier(.22,1,.36,1)}' +
    '#curator-tools-btn .hp-wag{transform-box:fill-box;transform-origin:left bottom;transition:transform .4s ease}' +
    '#curator-tools-btn:hover:not(.hp-on) .hp-cat{transform:translateY(128px)}' +
    '#curator-tools-btn:hover:not(.hp-on) .hp-tail{transform:translate(-29px,2px)}' +
    '#curator-tools-btn.hp-on .hp-cat{transform:translateY(15px)}' +
    '#curator-tools-btn.hp-on .hp-tail{transform:translate(-19px,-8px)}' +
    '#curator-tools-btn.hp-on .hp-wag{animation:hp-wag-kf 1.5s ease-in-out infinite}' +
    '#curator-tools-btn .hp-envin{display:none}' +
    '#curator-tools-btn.hp-mail .hp-envin{display:block}' +
    '#curator-tools-btn.hp-mail .hp-envin .hp-an{animation:hp-env-back .8s ease-out}' +
    '#curator-tools-btn.hp-mail.hp-on .hp-envin{display:none}' +
    '@keyframes hp-env-back{0%{transform:translate(0px,45px);opacity:0}100%{transform:translate(0px,0px);opacity:1}}' +
    '@keyframes hp-wag-kf{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}';

  function catboxStyle() {
    if (document.getElementById('eduson-catbox-css')) return;
    try {
      const st = document.createElement('style');
      st.id = 'eduson-catbox-css';
      st.textContent = CATBOX_CSS;
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  }
  // Синхронизировать «кот выпрыгнул / спрятался» с состоянием панели.
  function setCatOpen(on) {
    const b = document.getElementById('curator-tools-btn');
    if (!b) return;
    const was = b.classList.contains('hp-on');
    b.classList.toggle('hp-on', !!on);
    if (on && !was && b.classList.contains('hp-mail')) dropEnvelope(b);   // нажали (открыли Хэлпер) — конверт падает
  }

  // Падение конверта — отдельный fixed-слой поверх страницы (не обрезается шапкой и не прячется под чужими блоками):
  // стартует ровно с места конверта в коробке (тот прячется по .hp-on), подскакивает вверх, затем падает вниз ~287px (в 1,5 раза короче первой версии, 430px),
  // покачиваясь, и растворяется. Вернётся конверт сам — когда Хэлпер закроют (.hp-envin снова покажется).
  function dropEnvelope(btn) {
    const svg = btn.querySelector('svg.hp-catbox');
    if (!svg) return;
    const sr = svg.getBoundingClientRect();
    if (!sr.width) return;
    const k = sr.width / 200;                                   // px на единицу viewBox
    const cx = sr.left + 80 * k, cy = sr.top + (42 + 128) * k;  // центр конверта в коробке (viewBox 0 -128 200 278)
    const W = 24 * 4.8 * k;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:' + (cx - W / 2) + 'px;top:' + (cy - W / 2) + 'px;width:' + W + 'px;height:' + W + 'px;transform:rotate(-10deg);';
    el.innerHTML = '<svg viewBox="0 0 24 24" width="' + W + '" height="' + W + '" aria-hidden="true">' + ENV_SHAPE + '</svg>';
    document.body.appendChild(el);
    const F = Math.max(80, Math.min(287, window.innerHeight - cy - 24));
    const kf = function (y, x, r, o, off, ease) { return { transform: 'translate(' + x + 'px,' + Math.round(y) + 'px) rotate(' + r + 'deg)', opacity: o, offset: off, easing: ease }; };
    try {
      const a = el.animate([
        kf(0, 0, -10, 1, 0, 'ease-out'),
        kf(-16, 0, -18, 1, 0.13, 'cubic-bezier(.5,0,.85,.6)'),
        kf(F * 0.30, 5, 2, 1, 0.5, 'linear'),
        kf(F * 0.72, -5, 18, 1, 0.82, 'linear'),
        kf(F, 6, 30, 0, 1)
      ], { duration: 1750, fill: 'forwards' });
      a.onfinish = function () { el.remove(); };
    } catch (e) { el.remove(); }
    setTimeout(function () { if (el.parentNode) el.remove(); }, 2300);
  }

  function makeCuratorBtn() {
    catboxStyle();
    const btn = document.createElement('div');
    btn.id = 'curator-tools-btn';
    btn.title = 'Пинги в Телеграм и справочник тегов';
    // Рамка коробки = 1:1 рамка подложек 🔑/🧲 (makeHdrIcon): белый квадрат 30×28, контур #5F6368
    // 1.5px, радиус 6, без тени. overflow:visible — чтобы кот и хвост выпрыгивали за верх.
    btn.style.cssText = 'position:relative;width:30px;height:28px;flex:0 0 auto;box-sizing:border-box;' +
      'display:flex;align-items:center;justify-content:center;cursor:pointer;overflow:visible;' +
      'background:#fff;border:1.5px solid #5F6368;border-radius:6px;transition:background .15s;';
    btn.innerHTML = BTN_SVG;
    btn.onmouseenter = function () { btn.style.background = '#EEF0F3'; };
    btn.onmouseleave = function () { btn.style.background = '#fff'; };
    btn.onclick = function (e) { e.stopPropagation(); togglePanel(); };
    if (document.getElementById(PANEL_ID)) btn.classList.add('hp-on');
    return btn;
  }

  function ensureButton() {
    const bar = document.querySelector('.request-content-title-act');
    if (!bar) {
      const w = document.getElementById('curator-hdr'); if (w) w.remove();
      const b = document.getElementById('curator-tools-btn'); if (b) b.remove();
      return;
    }
    const helper = document.getElementById('eduson-hdr-btns');
    let btn = document.getElementById('curator-tools-btn');

    if (helper && helper.parentElement === bar) {
      // Хэлпер установлен — кладём кнопку ПЕРВОЙ В ЕГО контейнер (общий gap, один отступ
      // на всю группу). Порядок слева направо: 💬 пинги · 🔑 ключ · 🧲 магнит —
      // магнит крайний справа, чтобы Наталья не задевала его случайно.
      const standalone = document.getElementById('curator-hdr');
      if (standalone) standalone.remove();
      btn = document.getElementById('curator-tools-btn');
      if (!btn) btn = makeCuratorBtn();
      if (btn.parentElement !== helper || helper.firstElementChild !== btn) helper.insertBefore(btn, helper.firstChild);
      return;
    }

    // Хэлпера нет — свой контейнер в том же стиле (float:right, gap:5px, отступ справа 14px).
    let wrap = document.getElementById('curator-hdr');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'curator-hdr';
      wrap.style.cssText = 'float:right;display:flex;align-items:center;gap:5px;height:34px;margin:0 14px 0 6px;';
      wrap.appendChild((btn && !btn.parentElement) ? btn : makeCuratorBtn());
    }
    if (bar.lastElementChild !== wrap) bar.appendChild(wrap);
  }

  // Фоновый прогрев списка уроков курса при открытии чата — чтобы вкладка «Урок» открывалась сразу.
  const WARM_LESSONS_ON_LOAD = true; // фоновый прогрев списка уроков курса при открытии чата
  let _lessonWarmedCase = '';
  function warmLessons() {
    if (!WARM_LESSONS_ON_LOAD) return;
    const cid = (location.pathname.match(/(\d{2,4}-\d{5,})/) || [])[1] || '';
    if (!cid || cid === _lessonWarmedCase) return;
    if (!adminLinksInCard().length) return;      // ссылок на админку в карточке ещё нет
    _lessonWarmedCase = cid;
    try { loadLessons().catch(function () {}); } catch (e) {}
  }

  console.log(TAG, 'запущен, версия ' + VER, '| host:', location.hostname);
  // На eduson.amocrm.ru скрипт нужен только ради разрешения @connect (чтения сделки) — UI не строим.
  // Вместо setInterval(1.5с) — реакция на изменения страницы + редкая страховка (см. keepSynced в Хэлпере выше).
  function keepSynced(fn) {
    let pending = false;
    const kick = function () {
      if (pending) return;
      pending = true;
      setTimeout(function () { pending = false; try { fn(); } catch (e) {} }, 500);
    };
    try {
      new MutationObserver(kick).observe(document.body || document.documentElement,
        { childList: true, subtree: true });
    } catch (e) { /* нет MutationObserver — останется страховочный интервал */ }
    window.addEventListener('popstate', kick);
    setInterval(function () { if (!document.hidden) { try { fn(); } catch (e) {} } }, 5000);
    try { fn(); } catch (e) {}
  }
  if (ON_OMNI) {
    keepSynced(function () { ensureButton(); try { boardApplyMail(); } catch (e) {} try { warmLessons(); } catch (e) {} try { warmHomework(); } catch (e) {} });
    startBoardWatch();   // табло посланий: конверт на коробке кота, пока есть послание
  }
  })();

})();
