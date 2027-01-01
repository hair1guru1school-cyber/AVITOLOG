/**
 * Contract Generator — генерация договоров в разделе CLIENT
 * Модули: ContractGenerator (main), ContractForm, ContractPreview, generateContract
 */
(function() {
  'use strict';

  // Исполнители для договора
  var EXECUTORS = {
    filipp: {
      key: 'filipp',
      name: 'ИП Шинков Филипп Аркадьевич',
      fullName: 'ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ ШИНКОВ ФИЛИПП АРКАДЬЕВИЧ',
      legalAddress: '142000, РОССИЯ, МОСКОВСКАЯ ОБЛ, Г ДОМОДЕДОВО, МКР ЗАПАДНЫЙ, УЛ СЕМЕНОВСКАЯ, Д 23/13',
      inn: '500915387195',
      ogrn: '322508100110311',
      account: '40802810400003078140',
      bank: 'АО «ТБанк»',
      bankInn: '7710140679',
      bik: '044525974',
      corrAccount: '30101810145250000974',
      bankAddress: '127287, г. Москва, ул. Хуторская 2-я, д. 38А, стр. 26',
      phone: '+7 985 332 55 41'
    },
    regina: {
      key: 'regina',
      name: 'ИП Константинова Регина Владимировна',
      fullName: 'ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ КОНСТАНТИНОВА РЕГИНА ВЛАДИМИРОВНА',
      legalAddress: '665714, РОССИЯ, ИРКУТСКАЯ ОБЛ, Г БРАТСК, ЖИЛРАЙОН ГИДРОСТРОИТЕЛЬ, УЛ СОСНОВАЯ, Д 5А, КВ 33',
      inn: '380583881830',
      ogrn: '325385000091613',
      account: '40802810600008615971',
      bank: 'АО «ТБанк»',
      bankInn: '7710140679',
      bik: '044525974',
      corrAccount: '30101810145250000974',
      bankAddress: '127287, г. Москва, ул. Хуторская 2-я, д. 38А, стр. 26',
      phone: '',
      footerImage: 'assets/contract_footer_regina.jpg'
    }
  };
  var EXECUTOR = EXECUTORS.filipp;
  var CONTRACT_DRAFT_KEY = 'avitolog_contract_draft_v2';

  function contractDraftKey(binding) {
    var identity = typeof window.__avitologBackendIdentity === 'function' ? window.__avitologBackendIdentity() || {} : {};
    var clientKey = typeof window.AVITOLOG_KEY === 'function' ? window.AVITOLOG_KEY('avitolog_clients') : 'avitolog_clients';
    var scope = binding ? binding.scope : JSON.stringify([identity.id || '', clientKey, window.AVITOLOG_KEY_EMAIL || '']);
    return CONTRACT_DRAFT_KEY + ':' + JSON.stringify([scope, binding && binding.clientId || '', binding && binding.folderId || '']);
  }

  function loadContractDraft(binding) {
    try {
      var raw = sessionStorage.getItem(contractDraftKey(binding));
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveContractDraft(data, binding) {
    try {
      sessionStorage.setItem(contractDraftKey(binding), JSON.stringify(data || {}));
    } catch (e) {}
  }

  function clearContractDraft(binding) {
    try {
      sessionStorage.removeItem(contractDraftKey(binding));
    } catch (e) {}
  }

  function getExecutor(data) {
    var key = data && data.executorKey ? String(data.executorKey) : 'filipp';
    return EXECUTORS[key] || EXECUTORS.filipp;
  }

  function executorLine(label, value, br) {
    var v = String(value == null ? '' : value).trim();
    if (!v) return '';
    return (br === false ? '' : '<br>') + (label ? label + ' ' : '') + v;
  }

  function numberToWordsRu(num) {
    var n = Math.max(0, parseInt(num, 10) || 0);
    if (!n) return 'ноль';
    var unitsMale = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
    var unitsFemale = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
    var teens = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
    var tens = ['', 'десять', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
    var hundreds = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
    function morph(x, f1, f2, f5) {
      var n100 = x % 100;
      if (n100 >= 11 && n100 <= 19) return f5;
      var n10 = x % 10;
      if (n10 === 1) return f1;
      if (n10 >= 2 && n10 <= 4) return f2;
      return f5;
    }
    function triadToWords(x, female) {
      var out = [];
      var h = Math.floor(x / 100);
      var t = Math.floor((x % 100) / 10);
      var u = x % 10;
      if (h) out.push(hundreds[h]);
      if (t > 1) {
        out.push(tens[t]);
        if (u) out.push((female ? unitsFemale : unitsMale)[u]);
      } else if (t === 1) {
        out.push(teens[u]);
      } else if (u) {
        out.push((female ? unitsFemale : unitsMale)[u]);
      }
      return out.join(' ');
    }
    var parts = [];
    var millions = Math.floor(n / 1000000);
    var thousands = Math.floor((n % 1000000) / 1000);
    var rest = n % 1000;
    if (millions) parts.push(triadToWords(millions, false) + ' ' + morph(millions, 'миллион', 'миллиона', 'миллионов'));
    if (thousands) parts.push(triadToWords(thousands, true) + ' ' + morph(thousands, 'тысяча', 'тысячи', 'тысяч'));
    if (rest) parts.push(triadToWords(rest, false));
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  function normalizeMoneyValue(v) {
    var n = parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
  }
  function formatMoneyValue(v) {
    return String(normalizeMoneyValue(v) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function getContractClientDisplayName(data) {
    data = data || {};
    var embeddedReq = parseRequisitesFromText([data.fullName, data.shortName, data.companyName, data.fio].filter(Boolean).join('\n'));
    function pick(field) {
      var own = data[field] || '';
      var looksLikeReqBlock = /(^|\n)\s*(?:\u041d\u0430\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u043d\u0438\u0435|\u0418\u041d\u041d|\u041a\u041f\u041f|\u041e\u0413\u0420\u041d|\u041e\u0413\u0420\u041d\u0418\u041f|\u0420\u0430\u0441\u0447[\u0435\u0451]\u0442\u043d\u044b\u0439|\u0411\u0430\u043d\u043a|\u0411\u0418\u041a|\u041a\u043e\u0440\u0441\u0447[\u0435\u0451]\u0442)\s*:/i.test(String(own));
      return looksLikeReqBlock ? (embeddedReq[field] || '') : (own || embeddedReq[field] || '');
    }
    return pick('shortName') || pick('fullName') || pick('companyName') || pick('fio') || 'Заказчик';
  }

  // Шаблоны договора (на основе документов пользователя)
  function getContractMainTemplate(data) {
    var executor = getExecutor(data);
    var embeddedReq = parseRequisitesFromText([data.fullName, data.shortName, data.companyName, data.fio].filter(Boolean).join('\n'));
    function pickClientField(field) {
      var own = data[field] || '';
      var looksLikeReqBlock = /(^|\n)\s*(?:\u041d\u0430\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u043d\u0438\u0435|\u0418\u041d\u041d|\u041a\u041f\u041f|\u041e\u0413\u0420\u041d|\u041e\u0413\u0420\u041d\u0418\u041f|\u0420\u0430\u0441\u0447[\u0435\u0451]\u0442\u043d\u044b\u0439|\u0411\u0430\u043d\u043a|\u0411\u0418\u041a|\u041a\u043e\u0440\u0441\u0447[\u0435\u0451]\u0442)\s*:/i.test(String(own));
      return looksLikeReqBlock ? (embeddedReq[field] || own || '') : (own || embeddedReq[field] || '');
    }
    var clientName = getContractClientDisplayName(data);
    var contractDate = data.contractDate || data.startDate || '—';
    var startDate = data.startDate || '—';
    var endDate = data.endDate || '—';
    var daysCreate = data.daysCreate || '—';
    var daysManage = data.daysManage || '—';
    var includeExtraManage = String(data.extraManageEnabled || '').toLowerCase() === '1';
    var extraManageDays = parseInt(String(data.extraManageDays || '').trim(), 10);
    if (!isFinite(extraManageDays) || extraManageDays < 0) extraManageDays = 0;
    var manageOrderText = daysManage + ' дней ведения аккаунта';
    if (includeExtraManage && extraManageDays > 0) {
      var baseManageDays = parseInt(String(daysManage).replace(/[^\d]/g, ''), 10);
      var totalManageText = isFinite(baseManageDays) && baseManageDays > 0
        ? ' (итого ' + (baseManageDays + extraManageDays) + ' дней ведения)'
        : '';
      manageOrderText += ' + ' + extraManageDays + ' дней дополнительного ведения аккаунта' + totalManageText;
    }
    var costNum = normalizeMoneyValue(data.cost);
    var costFmt = String(costNum || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    var costWords = numberToWordsRu(costNum);
    var clientInn = pickClientField('inn');
    var clientKpp = pickClientField('kpp');
    var clientOgrn = pickClientField('ogrn');
    var clientLegalAddress = pickClientField('legalAddress');
    var clientActualAddress = pickClientField('actualAddress');
    var clientPostalAddress = pickClientField('postalAddress');
    var clientCeo = pickClientField('ceo');
    var clientEmail = pickClientField('email');
    var clientShortName = pickClientField('shortName');
    var clientAccount = pickClientField('account');
    var clientBank = pickClientField('bank');
    var clientBik = pickClientField('bik');
    var clientCorr = pickClientField('corrAccount');
    var clientPhone = pickClientField('phone') || pickClientField('contacts');
    function hasClientValue(v) {
      var s = String(v == null ? '' : v).trim();
      if (!s) return false;
      return s !== '—' && s !== '-';
    }
    function clientRow(label, value) {
      if (!hasClientValue(value)) return '';
      return '◆ ' + (label ? (label + ' ') : '') + value + '<br>';
    }
    function sameClientName(a, b) {
      function norm(v) {
        return String(v || '')
          .replace(/^\s*(?:наименование|название|кратко)\s*:\s*/i, '')
          .replace(/[«»"]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
      }
      return !!norm(a) && norm(a) === norm(b);
    }
    if (sameClientName(clientShortName, clientName)) clientShortName = '';
    var leftBullets =
      '<div style="font-size:8.7pt;line-height:1.24">' +
      '◆ ' + executor.name + '<br>' +
      '◆ ИНН ' + executor.inn + '<br>' +
      '◆ ОГРНИП ' + executor.ogrn + '<br>' +
      '◆ Р/С ' + executor.account + '<br>' +
      '◆ ' + executor.bank + '<br>' +
      '◆ БИК ' + executor.bik + '<br>' +
      '◆ К/С ' + executor.corrAccount +
      executorLine('◆ Тел.', executor.phone) +
      '</div>';
    var rightRows =
      '◆ ' + clientName + '<br>' +
      clientRow('Кратко', clientShortName) +
      clientRow('Юр. адрес', clientLegalAddress) +
      clientRow('Факт. адрес', clientActualAddress) +
      clientRow('Почт. адрес', clientPostalAddress) +
      clientRow('Директор', clientCeo) +
      clientRow('ИНН', clientInn) +
      clientRow('КПП', clientKpp) +
      clientRow('ОГРН', clientOgrn) +
      clientRow('Р/С', clientAccount) +
      clientRow('', clientBank) +
      clientRow('БИК', clientBik) +
      clientRow('К/С', clientCorr) +
      clientRow('E-mail', clientEmail) +
      clientRow('Тел.', clientPhone);
    if (rightRows.endsWith('<br>')) rightRows = rightRows.slice(0, -4);
    var rightBullets = '<div style="font-size:8.7pt;line-height:1.24">' + rightRows + '</div>';
    var clientLegalRows =
      clientRow('', clientName) +
      clientRow('Кратко', clientShortName) +
      clientRow('Юридический адрес', clientLegalAddress) +
      clientRow('Фактический адрес', clientActualAddress) +
      clientRow('Почтовый адрес', clientPostalAddress) +
      clientRow('Генеральный директор', clientCeo) +
      clientRow('ИНН', clientInn) +
      clientRow('КПП', clientKpp) +
      clientRow('ОГРН', clientOgrn) +
      clientRow('Р/С', clientAccount) +
      clientRow('Банк', clientBank) +
      clientRow('БИК', clientBik) +
      clientRow('К/С', clientCorr) +
      clientRow('E-mail', clientEmail) +
      clientRow('Тел.', clientPhone);

    return '' +
      '<h2 style="text-align:center;font-size:15.2pt;line-height:1.14;margin:2px 0 4px;letter-spacing:.15px;font-weight:800">Договор Возмездного<br>Оказания Услуг от ' + contractDate + '</h2>' +
      '<div style="text-align:center;font-size:10pt;line-height:1.28;margin:0 0 6px">' +
        '<div style="white-space:normal;overflow-wrap:anywhere"><strong>' + executor.name + '</strong> именуемый в дальнейшем "Исполнитель", с одной стороны, и</div>' +
        '<div style="white-space:normal;overflow-wrap:anywhere"><strong>' + clientName + '</strong> именуемый в дальнейшем "Заказчик"</div>' +
      '</div>' +
      '<table style="width:100%;border-collapse:collapse;margin:3px 0 6px;border:1px solid #2d2d2d">' +
        '<tr>' +
          '<td style="width:50%;vertical-align:top;padding:6px 8px;border-right:1px solid #2d2d2d">' + leftBullets + '</td>' +
          '<td style="width:50%;vertical-align:top;padding:6px 8px">' + rightBullets + '</td>' +
        '</tr>' +
      '</table>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>1. ПРЕДМЕТ ДОГОВОРА. СРОКИ ОКАЗАНИЯ УСЛУГ</strong></p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 3px">1.1. Исполнитель обязуется, по заданию Заказчика, оказывать услуги по созданию и ведению рекламной кампании на сайте Avito.ru (далее — «Авито»), а Заказчик обязуется оплатить эти услуги в полном объеме.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">1.2. Сроки оказания услуг:</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">1.2.1. Начало оказания услуг: ' + startDate + '</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">1.2.2. Окончание оказания услуг: ' + endDate + '</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 4px">1.2.3. Порядок услуг: ' + daysCreate + ' дней создание рекламы + ' + manageOrderText + '</p>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>2. ПРАВА И ОБЯЗАННОСТИ СТОРОН</strong></p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 3px">2.1. Исполнитель обязуется: 2.1.1. Оказать услуги, предусмотренные п. 1.1 настоящего Договора, лично. 2.1.2. Оказать услуги в сроки, установленные п. 1.2 настоящего Договора. 2.1.3. Исполнять указания Заказчика относительно порядка оказания услуг, при условии, что они не противоречат настоящему Договору и законодательству.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 3px">2.2. Заказчик обязуется: 2.2.1. Предоставить Исполнителю необходимые материалы и документы для оказания услуг не позднее [7] календарных дней с момента заключения Договора. 2.2.2. Оплатить услуги Исполнителя в соответствии с разделом 3 настоящего Договора. 2.2.3. Оказывать содействие Исполнителю в оказании услуг по настоящему Договору.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 3px">2.3. Заказчик вправе отказаться от исполнения настоящего Договора, предупредив об этом Исполнителя в письменной форме не менее, чем за двадцать четыре часа до начала рекламной кампании, при условии оплаты Исполнителю фактически понесенных им расходов.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 4px">2.4. Исполнитель вправе отказаться от исполнения настоящего Договора, предупредив об этом Заказчика не менее чем за двадцать четыре часа до начала рекламной кампании, при условии полного возмещения Заказчику материальных затрат в размере <strong>' + costWords + ' (' + costFmt + ') рублей 00 копеек</strong>.</p>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>3. ЦЕНА ДОГОВОРА И ПОРЯДОК РАСЧЕТОВ</strong></p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 3px">3.1. Стоимость услуг по настоящему Договору составляет <strong>' + costWords + ' (' + costFmt + ') рублей 00 копеек</strong> и является фиксированной.<br>Указанная стоимость не включает расходы на размещение и продвижение объявлений на платформе Авито, которые при необходимости оплачиваются Заказчиком самостоятельно напрямую платформе Авито.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">3.2. Оплата услуг осуществляется в следующем порядке:</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">3.2.1. Заказчик производит <strong>100% предоплату</strong> в размере <strong>' + costWords + ' (' + costFmt + ') рублей 00 копеек</strong> до начала оказания услуг.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">3.2.2. Дополнительных платежей за услуги Исполнителя по настоящему Договору не предусмотрено.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">3.3. В случае непредоставления Заказчиком необходимых материалов либо неисполнения иных обязательств, препятствующих оказанию услуг, Исполнитель вправе приостановить оказание услуг без возврата уплаченных денежных средств.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 4px">3.4. Возврат денежных средств возможен исключительно в случае существенного и документально подтверждённого невыполнения условий Договора Исполнителем.</p>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>4. ОТВЕТСТВЕННОСТЬ СТОРОН И УСЛОВИЯ ИСПОЛНЕНИЯ</strong></p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.1. Стороны несут ответственность за нарушение условий настоящего договора в соответствии с законодательством Российской Федерации.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.2. Исполнитель несёт ответственность за качество оказанных услуг, при условии их полного выполнения на основании предоставленных Заказчиком данных, а также соблюдения Заказчиком всех требований, предусмотренных стратегией продвижения.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.3. Исполнитель оказывает услуги согласно согласованному объёму работ, включая разработку объявлений, инфографики, настройку автозагрузки и иных инструментов. При условии запуска всех компонентов (отзывы, тариф, бюджет), отклик от аудитории может быть ожидаем в течение 7 (семи) рабочих дней, однако конкретные показатели (заявки, обращения и т.п.) не подлежат гарантийному обеспечению ввиду внешних факторов.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.4. Исполнитель вправе по собственному усмотрению продлить срок ведения рекламной кампании до 30 календарных дней без дополнительной оплаты, если это необходимо для достижения наилучшего результата.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.5. Заказчик вправе требовать уменьшения стоимости услуг только при наличии существенных недостатков в выполненной работе, подтвержденных документально.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.6. Заказчик подтверждает, что неисполнение им части условий (в том числе неиспользование рекламного бюджета, отсутствие отзывов, неполная реализация стратегии) освобождает Исполнителя от ответственности за итоговую результативность.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">4.7. Обстоятельства непреодолимой силы освобождают обе стороны от ответственности. В таком случае сроки исполнения обязательств отодвигаются на период действия соответствующих обстоятельств.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 4px">4.8. Отзывы, касающиеся оказанных услуг, могут быть оставлены не ранее чем через 30 календарных дней с начала работы по договору. В случае несоблюдения данного условия Сторона, допустившая нарушение, обязана возместить другой Стороне понесённые ею репутационные или иные убытки.</p>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>5. ПРОЧИЕ УСЛОВИЯ</strong></p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">5.1. Настоящий Договор вступает в силу с момента его подписания и действует до полного исполнения Сторонами своих обязательств по нему.<br>Факт оплаты Заказчиком услуг, указанных в разделе 3 настоящего Договора, в том числе посредством банковского перевода или оплаты по реквизитам Исполнителя, считается полным и безусловным принятием условий настоящего Договора и имеет юридическую силу, равную подписанию документа обеими Сторонами.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">5.2. Во всем, что не урегулировано настоящим Договором, подлежит применению действующее законодательство Российской Федерации.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 1px">5.3. Все изменения и дополнения к настоящему Договору должны быть составлены в письменной форме и подписаны обеими Сторонами.</p>' +
      '<p style="font-size:8.35pt;line-height:1.18;margin:0 0 4px">5.4. Настоящий Договор составлен в двух экземплярах, имеющих равную юридическую силу, по одному экземпляру для каждой из Сторон.</p>' +

      '<p style="font-size:8.8pt;line-height:1.2;margin:4px 0 3px">Стороны.</p>' +

      '<p style="font-size:9.2pt;line-height:1.2;margin:4px 0 3px"><strong>6. АДРЕСА И БАНКОВСКИЕ РЕКВИЗИТЫ СТОРОН</strong></p>' +
      '<table style="width:100%;border-collapse:collapse;margin:0 0 8px;font-size:8.35pt;line-height:1.18">' +
        '<tr>' +
          '<td style="width:50%;vertical-align:top;padding:0 8px 0 0">' +
            '<div style="font-weight:700;margin:0 0 4px">Заказчик:</div>' +
            '<div>' + clientName + '</div>' +
            clientLegalRows.replace(/◆\s*/g, '<div>').replace(/<br>/g, '</div>') +
          '</td>' +
          '<td style="width:50%;vertical-align:top;padding:0 0 0 8px">' +
            '<div style="font-weight:700;margin:0 0 4px">Исполнитель:</div>' +
            '<div>' + executor.fullName + '</div>' +
            '<div>Юр. адрес: ' + executor.legalAddress + '</div>' +
            '<div>ИНН ' + executor.inn + '</div>' +
            '<div>ОГРНИП ' + executor.ogrn + '</div>' +
            '<div>Р/С ' + executor.account + '</div>' +
            '<div>Банк ' + executor.bank + '</div>' +
            '<div>ИНН банка ' + executor.bankInn + '</div>' +
            '<div>БИК ' + executor.bik + '</div>' +
            '<div>К/С ' + executor.corrAccount + '</div>' +
            '<div>Адрес банка: ' + executor.bankAddress + '</div>' +
          '</td>' +
        '</tr>' +
      '</table>';
  }

  function getAppendix1Template(data) {
    var executor = getExecutor(data);
    var costFmt = String(data.cost || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    var clientName = getContractClientDisplayName(data);
    var startDate = data.startDate || '—';
    var endDate = data.endDate || '—';
    return '<h3 style="font-size:12pt;margin:24px 0 12px">Приложение № 1 к договору с ' + clientName + ' оказания услуг по размещению рекламы</h3>' +
      '<p style="font-size:10pt;margin-bottom:12px">от ' + (data.startDate || '') + '</p>' +
      '<p style="font-size:11pt;font-weight:700;margin-bottom:12px">Перечень услуг и сроки реализации:</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:10pt;margin:12px 0">' +
      '<tr style="background:#f5f5f5"><th style="border:1px solid #ddd;padding:8px;text-align:left">№</th><th style="border:1px solid #ddd;padding:8px">Наименование услуги</th><th style="border:1px solid #ddd;padding:8px">Дата начала</th><th style="border:1px solid #ddd;padding:8px">Дата окончания</th><th style="border:1px solid #ddd;padding:8px">Кол-во дней</th><th style="border:1px solid #ddd;padding:8px">Стоимость, руб.</th></tr>' +
      '<tr><td style="border:1px solid #ddd;padding:8px">1</td><td style="border:1px solid #ddd;padding:8px">Создание объявлений (фото, тексты, офферы, СЕО-анализ)</td><td style="border:1px solid #ddd;padding:8px">' + startDate + '</td><td style="border:1px solid #ddd;padding:8px">' + endDate + '</td><td style="border:1px solid #ddd;padding:8px">' + (data.daysCreate || '') + '</td><td style="border:1px solid #ddd;padding:8px">часть суммы</td></tr>' +
      '<tr><td style="border:1px solid #ddd;padding:8px">2</td><td style="border:1px solid #ddd;padding:8px">Постинг и продвижение объявлений</td><td style="border:1px solid #ddd;padding:8px">' + startDate + '</td><td style="border:1px solid #ddd;padding:8px">' + endDate + '</td><td style="border:1px solid #ddd;padding:8px">' + (data.daysManage || '') + '</td><td style="border:1px solid #ddd;padding:8px">часть суммы</td></tr>' +
      '</table>' +
      '<p style="font-size:11pt;font-weight:700;margin:16px 0">Общая стоимость услуг по договору: ' + costFmt + ' руб.</p>' +
      '<p style="font-size:10pt;margin-top:12px">Исполнитель: ' + executor.name + '</p>' +
      '<p style="font-size:10pt">Заказчик: ' + clientName + '</p>';
  }

  function getAppendix2Template(data) {
    var executor = getExecutor(data);
    var clientName = getContractClientDisplayName(data);
    return '<h3 style="font-size:12pt;margin:24px 0 12px">ПРИЛОЖЕНИЕ № 2 к Договору возмездного оказания услуг</h3>' +
      '<p style="font-size:10pt;margin-bottom:12px">от ' + (data.startDate || '') + '</p>' +
      '<p style="font-size:11pt;font-weight:700;margin-bottom:12px">Техническое задание и описание оказываемых услуг</p>' +
      '<p style="font-size:10pt;margin-bottom:8px">Исполнитель: ' + executor.name + '</p>' +
      '<p style="font-size:10pt;margin-bottom:16px">Заказчик: ' + clientName + '</p>' +
      '<p style="font-size:11pt;line-height:1.6;margin-bottom:8px"><strong>Содержание:</strong></p>' +
      '<ol style="font-size:10pt;line-height:1.6;margin:0 0 16px 20px">' +
      '<li><strong>Предмет рекламной кампании</strong> — создание и ведение рекламной кампании на Avito для продвижения товаров/услуг заказчика.</li>' +
      '<li><strong>Этапы работ:</strong> анализ ниши и конкурентов; подготовка объявлений (заголовки, тексты, офферы, SEO); визуалы (инфографика, оформление карточек); размещение объявлений на Avito.</li>' +
      '<li><strong>Ведение кампании</strong> — мониторинг, правки текстов, заголовков и визуалов, тестирование формулировок.</li>' +
      '<li><strong>Действия при слабом отклике</strong> — изменение заголовков, текстов, изображений и структуры размещения.</li>' +
      '<li><strong>Обязанности заказчика</strong> — описание товаров/услуг, фотографии, контакты, доступ к аккаунту Avito.</li>' +
      '<li><strong>Оговорки</strong> — исполнитель не гарантирует конкретные показатели отклика, результат зависит от рынка, цен, сезона, бюджета и рейтинга аккаунта.</li>' +
      '</ol>';
  }
  function getServiceAppendixTemplate(data) {
    var executor = getExecutor(data);
    var appendixEnabled = String(data.appendixEnabled || '').toLowerCase() === '1';
    if (!appendixEnabled) return '';
    var selected = [];
    var infographicEnabled = String(data.infographicEnabled || '').toLowerCase() === '1';
    var botEnabled = String(data.botEnabled || '').toLowerCase() === '1';
    var scriptsEnabled = String(data.scriptsEnabled || '').toLowerCase() === '1';
    var includePackaging = String(data.packagingEnabled || '').toLowerCase() === '1';
    var includeExtraManage = String(data.extraManageEnabled || '').toLowerCase() === '1';
    var infographicPower = String(data.infographicPower || '').trim();
    var extraManageDays = parseInt(String(data.extraManageDays || '').trim(), 10);
    if (!isFinite(extraManageDays) || extraManageDays < 0) extraManageDays = 0;

    var startDate = shortRuDate(data.startDate);
    var endDate = shortRuDate(data.endDate);
    var soldCount = esc(data.soldCount || '');
    var costNum = normalizeMoneyValue(data.cost);
    var costFmt = formatMoneyValue(costNum);
    var manageCostNum = costNum > 0 ? Math.min(5000, costNum) : 0;
    var createCostNum = Math.max(0, costNum - manageCostNum);
    var createCostFmt = formatMoneyValue(createCostNum);
    var manageCostFmt = formatMoneyValue(manageCostNum);
    var clientName = esc(getContractClientDisplayName(data));
    var packageName = esc(data.packageName || '');
    function row(icon, name, qty, price) {
      return '<tr>' +
        '<td class="app-icon">' + icon + '</td>' +
        '<td colspan="2" class="app-name">' + name + '</td>' +
        '<td>' + startDate + '</td><td>' + endDate + '</td>' +
        '<td>' + (qty || '') + '</td><td>' + (price || '') + '</td>' +
      '</tr>';
    }
    selected.push(row('📈', 'Создание Excel-файлов с объявлениями<br><span>(фото, тексты, офферы, SEO-анализ, обход блоков)</span>', soldCount, createCostFmt));
    selected.push(row('📊', 'Постинг объявлений и их продвижение с помощью платных услуг, гибкое изменение рекламы под рынок', soldCount, manageCostFmt));
    if (infographicEnabled) selected.push(row('🖼', 'Инфографика на все карточки' + (packageName ? ' — тариф «' + packageName + '»' : '') + (infographicPower ? '<br><span>Уровень: ' + esc(infographicPower) + '</span>' : ''), '', '🎁'));
    if (includePackaging) selected.push(row('🎨', 'Дизайн магазина для бизнес-тарифа: баннеры ПК и мобильной версии', '6', '🎁'));
    if (botEnabled) selected.push(row('🤖', 'Автоответ с воронкой в Telegram-бот / канал и бонусный закреп', '1', '🎁'));
    if (includeExtraManage && extraManageDays > 0) selected.push(row('⏱', 'Дополнительное ведение и активность в аккаунте', extraManageDays + ' дн.', '🎁'));
    if (scriptsEnabled) selected.push(row('📘', 'Скрипты продаж, анализ целевой аудитории и ресерч в PDF', '1', '🎁'));
    String(data.extraServices || '').split(/\r?\n/).map(function(v) { return v.trim(); }).filter(Boolean).forEach(function(service) {
      selected.push(row('✦', esc(service.replace(/^🎁\s*/, '')), '', '🎁'));
    });

    return '' +
      '<div class="appendix-doc" style="font-family:Arial,sans-serif;color:#111">' +
        '<div style="text-align:right;font-size:11pt;line-height:1.35;margin:0 0 24px">' +
          '<div>Приложение № 1</div>' +
          '<div>к договору с <strong>' + clientName + '</strong></div>' +
          '<div>оказания услуг по размещению рекламы от <strong>' + esc(data.startDate || '') + '</strong></div>' +
        '</div>' +
        '<h2 style="font-family:Arial,sans-serif;text-align:center;font-size:18pt;margin:0 0 20px">Перечень услуг и сроки реализации</h2>' +
        '<table class="appendix-services-table" style="width:100%;border-collapse:collapse;table-layout:fixed;font-family:Arial,sans-serif;font-size:8pt">' +
          '<colgroup><col style="width:8%"><col style="width:13%"><col style="width:27%"><col style="width:12%"><col style="width:12%"><col style="width:10%"><col style="width:18%"></colgroup>' +
          '<thead><tr><th>№ п/п</th><th colspan="2">Наименование услуги</th><th>Начало работ</th><th>Конец работ</th><th>Количество (шт.)</th><th>Стоимость услуги, руб.</th></tr></thead>' +
          '<tbody>' + selected.join('') + '<tr class="app-total-row"><td></td><td colspan="5"></td><td><strong>' + costFmt + '</strong></td></tr></tbody>' +
        '</table>' +
        '<p style="font-size:13pt;font-weight:700;margin:18px 0 14px">Общая стоимость услуг, оказываемых по Договору: <span style="color:#165dff">' + costFmt + '</span> руб.</p>' +
        '<div style="font-size:11pt;font-weight:700;line-height:1.6"><div>Исполнитель: ' + esc(executor.name) + '</div><div>Заказчик: ' + clientName + '</div></div>' +
      '</div>';
  }

  function shortRuDate(value) {
    var parts = String(value || '').split('.');
    if (parts.length === 3) return esc(parts[0] + '.' + parts[1] + '.' + parts[2].slice(-2));
    return esc(value || '');
  }

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function generateContractDocuments(data) {
    if (!data) data = {};
    var today = new Date();
    var pad = function(n) { return (n < 10 ? '0' : '') + n; };
    if (!data.contractDate) data.contractDate = pad(today.getDate()) + '.' + pad(today.getMonth() + 1) + '.' + today.getFullYear();
    var gender = String(data.headerGender || 'm').toLowerCase() === 'f' ? 'f' : 'm';
    var headerImg = gender === 'f' ? 'assets/contract_header_women.png' : 'assets/contract_header_m.png';
    var headerFallbackImg = 'assets/contract_header_m.png';
    try {
      headerImg = new URL(gender === 'f' ? 'assets/contract_header_women.png' : 'assets/contract_header_m.png', window.location.href).href;
      headerFallbackImg = new URL('assets/contract_header_m.png', window.location.href).href;
    } catch (e) {}
    var headerHtml =
      '<div class="contract-doc-header" style="text-align:center;margin:0 auto 4px">' +
        '<img src="' + esc(headerImg) + '" width="621" height="398" alt="" onerror="if(!this.dataset.fallback){this.dataset.fallback=1;this.src=\'' + esc(headerFallbackImg) + '\';}else{this.style.display=\'none\';}" style="display:block;margin:0 auto;width:16.44cm;height:10.54cm;max-width:100%;object-fit:cover;object-position:center 42%">' +
      '</div>';
    var appendixHtml = getServiceAppendixTemplate(data).replace('<div style="page-break-before:always"></div>', '');
    var body = headerHtml + '<div class="contract-doc-body">' + getContractMainTemplate(data) + '</div>';
    var executor = getExecutor(data);
    var footerSrc = executor.footerImage || 'assets/contract_footer.png';
    var footerImg = footerSrc;
    try { footerImg = new URL(footerSrc, window.location.href).href; } catch (e) {}
    var footerHtml =
      '<div class="contract-doc-footer" style="text-align:center;margin:4px auto 0">' +
        '<img src="' + esc(footerImg) + '" width="621" height="285" alt="" onerror="this.style.display=\'none\'" style="display:block;margin:0 auto;width:16.44cm;height:7.54cm;max-width:100%;object-fit:contain">' +
      '</div>';
    var contract = '<div class="contract-document">' + body + footerHtml + '</div>';
    var appendix = appendixHtml
      ? '<div class="contract-document contract-appendix-document"><div class="contract-doc-body">' + appendixHtml + '</div>' + footerHtml + '</div>'
      : '';
    return { contract: contract, appendix: appendix };
  }

  function generateContract(data) {
    var docs = generateContractDocuments(data);
    return docs.contract + (docs.appendix || '');
  }

  function detectClientType(data) {
    var inn = (data.inn || '').replace(/\s/g, '');
    return inn.length > 0 ? 'company' : 'person';
  }

  function looksLikeRequisitesText(text) {
    var markers = String(text || '').match(/(?:Наименование|Название|ИНН(?:\s+банка)?|КПП(?:\s+банка)?|ОГРНИП|ОГРН|Расч[её]тный\s+сч[её]т|Р\/С|Банк|БИК|Корреспондентский\s+сч[её]т|Корсч[её]т|К\/С)/gi) || [];
    return markers.length >= 2;
  }

  function parseRequisitesFromText(text) {
    var t = String(text || '');
    var out = {};
    var pairs = [];
    function normKey(s) {
      return String(s || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[«»"']/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    }
    function setIfEmpty(field, value) {
      if (!value) return;
      if (!out[field]) out[field] = String(value).trim();
    }
    function rememberCompanyName(value) {
      var v = String(value || '').trim();
      if (!v) return;
      setIfEmpty('fullName', v);
      var orgName = v.match(/(?:ООО|АО|ПАО)\s*["«].+?["»]/i) || v.match(/(?:ООО|АО|ПАО)\s+[^\n,;]+/i) || v.match(/(?:ИП)\s+[А-Яа-яЁё\s\-]+/i);
      if (orgName) setIfEmpty('shortName', orgName[0].trim());
    }
    function extractEmail(v) {
      var m = String(v || '').match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/ig);
      return m && m.length ? m[0] : '';
    }
    function extractPhone(v) {
      var m = String(v || '').match(/\+?\d[\d\s\-()]{7,}\d/g);
      return m && m.length ? m[0].replace(/\s+/g, ' ').trim() : '';
    }

    var pairLabelPattern = '(?:Полное\s+наименование|Сокращенн(?:ое|ое)\s+наименование|Краткое\s+наименование|Наименование(?:\s+организации)?|Название(?:\s+организации)?|ИНН\s+банка|КПП\s+банка|ИНН\s*\/\s*КПП|Расч[её]тный\s+сч[её]т|Корреспондентский\s+сч[её]т|Корсч[её]т|ОГРНИП|ОГРН|КПП|ИНН|Р\/С|К\/С|БИК(?:\s+банка)?|Банк|Юридический\s+адрес|Почтовый\s+адрес|Фактический\s+адрес|Генеральный\s+директор|Директор|Руководитель|ФИО|Телефон|E-?mail|Эл\.?\s*почта)';
    var pairSource = t
      .replace(/\u00a0/g, ' ')
      .replace(/(?:^|\s)[#•◆]+\s*/g, '\n')
      .replace(new RegExp('[,;|]+\\s*(?=' + pairLabelPattern + '(?:\\s|:|=|[-–—]))', 'gi'), '\n');
    var knownPairRx = new RegExp('^(' + pairLabelPattern + ')\\s*(?::|=|[-–—])?\\s*(.+)$', 'i');
    pairSource.split(/\r?\n/).forEach(function(lineRaw) {
      var line = String(lineRaw || '').trim();
      if (!line) return;
      var mTab = line.match(/^([^\t]+)\t+(.+)$/);
      var mColon = line.match(/^([^:]{2,}?):\s*(.+)$/);
      var m2sp = line.match(/^(.+?)\s{2,}(.+)$/);
      var mKnown = line.match(knownPairRx);
      var left = '', right = '';
      if (mTab) { left = mTab[1]; right = mTab[2]; }
      else if (mColon) { left = mColon[1]; right = mColon[2]; }
      else if (m2sp) { left = m2sp[1]; right = m2sp[2]; }
      else if (mKnown) { left = mKnown[1]; right = mKnown[2]; }
      if (!left || !right) return;
      pairs.push({ key: left.trim(), value: right.trim() });
    });

    var rules = [
      { field: 'fio', rx: /^(фио|ф\.?\s*и\.?\s*о\.?|фамилия имя отчество|заказчик)$/ },
      { field: 'fullName', rx: /(^наименование$|^название$|полное наименование|наименование организации|официальное наименование|название организации|организация)/ },
      { field: 'shortName', rx: /(сокращенн(ое|ое) наименование|краткое наименование|сокр\.? наименование)/ },
      { field: 'legalAddress', rx: /(юридическ(ий|ого) адрес|адрес регистрации|юр\.? адрес)/ },
      { field: 'postalAddress', rx: /(почтов(ый|ого) адрес)/ },
      { field: 'actualAddress', rx: /(фактическ(ий|ого) адрес|факт\.? адрес|адрес компании)/ },
      { field: 'ceo', rx: /(генеральн(ый|ого) директор|директор|руководитель)/ },
      { field: 'accountingContacts', rx: /(бухгалтер|бухгалтерия|телефон.*бухгалтер)/ },
      { field: 'contacts', rx: /(телефон|эл\.?\s*почта|email|e-mail|контакт)/ },
      { field: 'innKpp', rx: /(инн\s*\/\s*кпп|инн кпп)/ },
      { field: 'bankInn', rx: /^инн банка$/ },
      { field: 'bankKpp', rx: /^кпп банка$/ },
      { field: 'inn', rx: /^инн$/ },
      { field: 'kpp', rx: /^кпп$/ },
      { field: 'ogrn', rx: /(огрн|огрнип)/ },
      { field: 'account', rx: /(расчетн(ый|ого) счет|расч[её]тн(ый|ого) сч[её]т|р\/с)/ },
      { field: 'corrAccount', rx: /(корреспондентск(ий|ого) счет|корреспондентск(ий|ого) сч[её]т|к\/с|кор\.?\s*сч)/ },
      { field: 'bik', rx: /(бик|бик банка)/ },
      { field: 'bank', rx: /^банк$|^банк\s/ },
      { field: 'edoGuid', rx: /(идентификатор участника эдо|guid|эдо)/ }
    ];

    function isLabelLine(line) {
      var k = normKey(line);
      return rules.some(function(r) { return r.rx.test(k); });
    }

    function applyFieldValue(field, rawValue) {
      var v = String(rawValue || '').trim();
      if (!v) return;
      if (field === 'fio') {
        setIfEmpty('fio', v);
        return;
      }
      if (field === 'innKpp') {
        var innKpp = v.match(/(\d{10,12})\s*\/\s*(\d{9})/);
        if (innKpp) {
          setIfEmpty('inn', innKpp[1]);
          setIfEmpty('kpp', innKpp[2]);
        } else setIfEmpty('innKpp', v);
        return;
      }
      if (field === 'inn') { var innMatch = v.match(/\d{10,12}/); if (innMatch) setIfEmpty('inn', innMatch[0]); return; }
      if (field === 'kpp') { var kppMatch = v.match(/\d{9}/); if (kppMatch) setIfEmpty('kpp', kppMatch[0]); return; }
      if (field === 'ogrn') { var ogrnMatch = v.match(/\d{13,15}/); if (ogrnMatch) setIfEmpty('ogrn', ogrnMatch[0]); return; }
      if (field === 'account') { var accountMatch = v.match(/\d{20}/); if (accountMatch) setIfEmpty('account', accountMatch[0]); return; }
      if (field === 'corrAccount') { var corrMatch = v.match(/\d{20}/); if (corrMatch) setIfEmpty('corrAccount', corrMatch[0]); return; }
      if (field === 'bik') { var bikMatch = v.match(/\d{9}/); if (bikMatch) setIfEmpty('bik', bikMatch[0]); return; }
      if (field === 'contacts') {
        setIfEmpty('contacts', v);
        setIfEmpty('phone', extractPhone(v));
        setIfEmpty('email', extractEmail(v));
        return;
      }
      if (field === 'accountingContacts') {
        setIfEmpty('accountingContacts', v);
        setIfEmpty('accountingPhone', extractPhone(v));
        setIfEmpty('accountingEmail', extractEmail(v));
        return;
      }
      if (field === 'bank') {
        var vv = v.replace(/^БИК\s*Банка$/i, '').trim();
        if (vv) setIfEmpty('bank', vv);
        return;
      }
      if (field === 'fullName') {
        rememberCompanyName(v);
        return;
      }
      setIfEmpty(field, v);
    }

    pairs.forEach(function(p) {
      var k = normKey(p.key);
      var v = String(p.value || '').trim();
      if (!v) return;
      var rule = rules.find(function(r) { return r.rx.test(k); });
      if (!rule) return;
      applyFieldValue(rule.field, v);
    });

    // 2nd pass: for DOCX tables that become "key line" + "value line"
    var lines = t.split(/\r?\n/).map(function(s) { return String(s || '').trim(); }).filter(Boolean);
    lines.some(function(line) {
      var ceoInline = String(line || '').match(/Генеральн(?:ый|ого)\s+директор\s+(.+)$/i);
      if (ceoInline && ceoInline[1]) {
        setIfEmpty('ceo', ceoInline[1].trim());
        return true;
      }
      return false;
    });
    for (var i = 0; i < lines.length - 1; i++) {
      var keyNorm = normKey(lines[i]);
      var rule2 = rules.find(function(r) { return r.rx.test(keyNorm); });
      var valueOffset = 1;
      if (!rule2 && i < lines.length - 2) {
        var joinedKeyNorm = normKey(lines[i] + ' ' + lines[i + 1]);
        rule2 = rules.find(function(r) { return r.rx.test(joinedKeyNorm); });
        if (rule2) valueOffset = 2;
      }
      if (!rule2) continue;
      if (rule2.field === 'ceo' && /генеральн(?:ый|ого)\s+директор\s+\S/i.test(lines[i])) continue;
      var next = String(lines[i + valueOffset] || '').trim();
      if (!next) continue;
      if (isLabelLine(next)) continue;
      applyFieldValue(rule2.field, next);
    }

    function digitsOnly(v) {
      return String(v || '').replace(/\D/g, '');
    }
    function isBankLabel(v, rx) {
      return rx.test(normKey(v));
    }
    for (var bi = 0; bi < lines.length; bi++) {
      var b0 = lines[bi] || '';
      var b1 = lines[bi + 1] || '';
      var b2 = lines[bi + 2] || '';
      var labelsLookLikeBankBlock =
        isBankLabel(b0, /(р\/с|расчетн|расч[её]тн)/) &&
        (isBankLabel(b1, /(к\/с|корреспондентск|кор\.?\s*сч)/) || isBankLabel(b2, /(к\/с|корреспондентск|кор\.?\s*сч)/)) &&
        (isBankLabel(b1, /бик/) || isBankLabel(b2, /бик/) || isBankLabel(lines[bi + 3] || '', /бик/));
      if (!labelsLookLikeBankBlock) continue;
      var nums = [];
      var bankParts = [];
      var seenNumeric = false;
      for (var bj = bi + 1; bj < Math.min(lines.length, bi + 18); bj++) {
        var rawLine = String(lines[bj] || '').trim();
        var ds = digitsOnly(rawLine);
        if (ds.length === 20 || ds.length === 9 || ds.length === 13 || ds.length === 15) {
          nums.push(ds);
          seenNumeric = true;
          continue;
        }
        if (seenNumeric && !isLabelLine(rawLine) && !/^(коды|e-?mail|телефон)$/i.test(rawLine)) {
          if (/(банк|втб|сбер|т-?банк|альфа|филиал|центральн)/i.test(rawLine)) bankParts.push(rawLine);
          else if (bankParts.length && bankParts.length < 3) bankParts.push(rawLine);
        }
      }
      nums.forEach(function(ds) {
        if (ds.length === 20 && !out.account) setIfEmpty('account', ds);
        else if (ds.length === 20 && !out.corrAccount) setIfEmpty('corrAccount', ds);
        else if (ds.length === 9 && !out.bik) setIfEmpty('bik', ds);
      });
      if (bankParts.length && (!out.bank || /^банковские$/i.test(out.bank))) {
        out.bank = bankParts.join(' ').replace(/\s+/g, ' ').replace(/Б\s+АНКА/ig, 'БАНКА').trim();
      }
    }

    for (var li = 0; li < lines.length; li++) {
      var current = lines[li] || '';
      var nextLine = lines[li + 1] || '';
      var next2Line = lines[li + 2] || '';
      var currentNorm = normKey(current);
      if (/^юридическ/.test(currentNorm) && /фактическ.*адрес|адрес/.test(normKey(nextLine)) && next2Line && !isLabelLine(next2Line)) {
        setIfEmpty('legalAddress', next2Line);
        setIfEmpty('actualAddress', next2Line);
      }
      if (/^коды/.test(currentNorm)) {
        for (var ci = li + 1; ci < Math.min(lines.length, li + 14); ci++) {
          var codeNorm = normKey(lines[ci]);
          if (/огрн/.test(codeNorm)) {
            for (var cv = ci + 1; cv < Math.min(lines.length, ci + 8); cv++) {
              var codeDigits = digitsOnly(lines[cv]);
              if (codeDigits.length === 13 || codeDigits.length === 15) {
                setIfEmpty('ogrn', codeDigits);
                break;
              }
            }
          }
        }
      }
    }

    var numericLines = lines.map(function(line, index) {
      return { index: index, value: digitsOnly(line) };
    }).filter(function(item) {
      return item.value.length === 9 || item.value.length === 10 || item.value.length === 12 || item.value.length === 13 || item.value.length === 15 || item.value.length === 20;
    });
    numericLines.some(function(item) {
      if ((item.value.length === 10 || item.value.length === 12) && !out.inn) {
        setIfEmpty('inn', item.value);
        return true;
      }
      return false;
    });
    numericLines.some(function(item) {
      if (item.value.length === 9 && !out.kpp && item.index < (numericLines.find(function(n) { return n.value.length === 20; }) || { index: 9999 }).index) {
        setIfEmpty('kpp', item.value);
        return true;
      }
      return false;
    });
    numericLines.forEach(function(item) {
      if (item.value.length === 20 && !out.account) setIfEmpty('account', item.value);
      else if (item.value.length === 20 && !out.corrAccount) setIfEmpty('corrAccount', item.value);
      else if (item.value.length === 9 && out.account && !out.bik) setIfEmpty('bik', item.value);
      else if ((item.value.length === 13 || item.value.length === 15) && !out.ogrn) setIfEmpty('ogrn', item.value);
    });
    if (!out.bank && out.bik) {
      var bikIdx = numericLines.find(function(item) { return item.value === out.bik; });
      if (bikIdx) {
        var inferredBankParts = [];
        for (var nb = bikIdx.index + 1; nb < Math.min(lines.length, bikIdx.index + 5); nb++) {
          var maybeBankLine = lines[nb] || '';
          if (isLabelLine(maybeBankLine) || /^\d+$/.test(digitsOnly(maybeBankLine))) break;
          if (/(банк|втб|сбер|т-?банк|альфа|филиал|центральн)/i.test(maybeBankLine) || inferredBankParts.length) inferredBankParts.push(maybeBankLine);
        }
        if (inferredBankParts.length) {
          out.bank = inferredBankParts.join(' ').replace(/\s+/g, ' ').replace(/Б\s+АНКА/ig, 'БАНКА').trim();
        }
      }
    }

    var m;
    function captureLabeledValue(labelPattern) {
      var stop = '(?=\\s+(?:Наименование|Название|ИНН\\s*:|КПП\\s*:|ОГРН|ОГРНИП|Расч[её]тный\\s+сч[её]т|Р/С|Банк\\s*:|БИК|Корсч[её]т|К/С|ИНН\\s+банка|КПП\\s+банка)\\s*:|$)';
      var re = new RegExp(labelPattern + '\\s*:\\s*([\\s\\S]+?)' + stop, 'i');
      var mm = t.match(re);
      return mm && mm[1] ? mm[1].replace(/\s+/g, ' ').trim() : '';
    }
    function captureDigits(labelPattern, lenPattern) {
      var value = captureLabeledValue(labelPattern);
      var mm = value.match(new RegExp('\\b(\\d{' + lenPattern + '})\\b'));
      return mm ? mm[1] : '';
    }
    rememberCompanyName(captureLabeledValue('(?:Наименование|Название)'));
    setIfEmpty('inn', captureDigits('ИНН', '10,12'));
    setIfEmpty('kpp', captureDigits('КПП', '9'));
    setIfEmpty('ogrn', captureDigits('ОГРН(?:ИП)?', '13,15'));
    setIfEmpty('account', captureDigits('(?:Расч[её]тный\\s+сч[её]т|Р/С)', '20'));
    setIfEmpty('bank', captureLabeledValue('Банк'));
    setIfEmpty('bik', captureDigits('БИК(?:\\s+банка)?', '9'));
    setIfEmpty('corrAccount', captureDigits('(?:Корсч[её]т|К/С)', '20'));

    m = t.match(/(?:^|[\s,;|])ИНН(?!\s+банка)[\s:]*(\d{10,12})/i); if (m) setIfEmpty('inn', m[1]);
    m = t.match(/(?:^|[\s,;|])КПП(?!\s+банка)[\s:]*(\d{9})/i); if (m) setIfEmpty('kpp', m[1]);
    m = t.match(/(?:^|[\s,;|])ОГРН[\s:]*(\d{13,15})/i); if (m) setIfEmpty('ogrn', m[1]);
    m = t.match(/(?:^|[\s,;|])ОГРНИП[\s:]*(\d{13,15})/i); if (m) setIfEmpty('ogrn', m[1]);
    m = t.match(/\b[р\/\s]*сч[её]т[\s:]*(\d{20})/i) || t.match(/\bр\/с[\s:]*(\d{20})/i) || t.match(/\b(\d{20})\b/); if (m) setIfEmpty('account', m[1]);
    m = t.match(/(?:^|[\s,;|])БИК(?:\s+банка)?[\s:]*(\d{9})/i); if (m) setIfEmpty('bik', m[1]);
    m = t.match(/\bк[оа]р[.\s]*сч[её]т[\s:]*(\d{20})/i) || t.match(/\bк\/с[\s:]*(\d{20})/i); if (m) setIfEmpty('corrAccount', m[1]);
    m = t.match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/ig); if (m && m.length) setIfEmpty('email', m[0]);
    m = t.match(/\+7[\d\s\-()]{8,}\d/g); if (m && m.length) setIfEmpty('phone', m[0].replace(/\s+/g, ' ').trim());
    m = t.match(/(?:ООО|АО|ПАО)\s*[«\"].+?[»\"]/i) || t.match(/(?:ИП)\s+[А-Яа-яЁё\s\-]+/i); if (m) rememberCompanyName(m[0]);
    m = t.match(/(?:ФИО|Ф\.?\s*И\.?\s*О\.?)\s*[:\-]?\s*([А-ЯЁ][а-яё-]{1,32}\s+[А-ЯЁ][а-яё-]{1,32}\s+[А-ЯЁ][а-яё-]{1,32})/i);
    if (m) setIfEmpty('fio', m[1]);
    if (!out.fio) {
      var fioGuess = t.match(/\b([А-ЯЁ][а-яё-]{1,32}\s+[А-ЯЁ][а-яё-]{1,32}\s+[А-ЯЁ][а-яё-]{1,32})\b/);
      if (fioGuess && !/(ООО|АО|ПАО|ИП|БАНК)/i.test(fioGuess[1])) setIfEmpty('fio', fioGuess[1]);
    }
    if (!out.fullName) {
      m = t.match(/Общество с ограниченной ответственностью\s+[«\"].+?[»\"]/i);
      if (m) setIfEmpty('fullName', m[0]);
    }
    if (!out.ceo) {
      m = t.match(/Генеральн(?:ый|ого)\s+директор\s+([А-ЯЁ][А-Яа-яЁё.\-\s]{2,80})/i);
      if (m) setIfEmpty('ceo', m[1].trim());
    }
    var bankMatch = t.match(/\b(ПАО СБЕРБАНК|СБЕРБАНК|Т-БАНК|ТБАНК|ВТБ|АЛЬФА-БАНК|ФИЛИАЛ\s+[«\"А-Яа-яЁё\s]+БАНКА\s+[А-Яа-яЁё\s()]+|[А-Яа-яЁё\s\-]+БАНК(?:\s|\(|$)[А-Яа-яЁё\s()]*)/i);
    if (bankMatch) setIfEmpty('bank', bankMatch[1].trim());
    if (!out.actualAddress) {
      var addr = t.match(/\d{6}\s*,?\s*РОССИЯ[^,\n]*(?:,\s*[^,\n]+){2,}/i);
      if (addr) setIfEmpty('actualAddress', addr[0]);
    }
    if (!out.legalAddress && out.actualAddress) setIfEmpty('legalAddress', out.actualAddress);
    if (!out.postalAddress && out.actualAddress) setIfEmpty('postalAddress', out.actualAddress);
    if (!out.contacts && (out.phone || out.email)) setIfEmpty('contacts', [out.phone, out.email].filter(Boolean).join(' / '));
    if (!out.accountingContacts && (out.accountingPhone || out.accountingEmail)) setIfEmpty('accountingContacts', [out.accountingPhone, out.accountingEmail].filter(Boolean).join(' / '));
    out.__pairs = pairs;
    return out;
  }

  var MAMMOTH_CDNS = [
    'https://unpkg.com/mammoth@1.6.0/mammoth.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
    'https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.min.js'
  ];
  var HTML2PDF_CDNS = [
    'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
    'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js',
    'https://unpkg.com/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js'
  ];
  var HTML2CANVAS_CDNS = [
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
    'https://unpkg.com/html2canvas@1.4.1/dist/html2canvas.min.js'
  ];
  var JSPDF_CDNS = [
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    'https://unpkg.com/jspdf@2.5.1/dist/jspdf.umd.min.js'
  ];
  var PDFJS_CDNS = [
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
    'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js'
  ];
  var TESSERACT_CDNS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
  ];

  function getMammoth(cb) {
    var m = (typeof window !== 'undefined' && window.mammoth) || (typeof mammoth !== 'undefined' ? mammoth : null);
    if (m && typeof m.extractRawText === 'function') {
      cb(null, m);
      return;
    }
    var idx = 0;
    var done = false;
    function finish(err, mm) {
      if (done) return;
      done = true;
      cb(err, mm || null);
    }
    function tryNext() {
      if (idx >= MAMMOTH_CDNS.length) {
        finish(new Error('Не удалось загрузить mammoth. Проверьте интернет или используйте .txt файл.'), null);
        return;
      }
      var src = MAMMOTH_CDNS[idx++];
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function() {
        var mm = window.mammoth;
        if (mm && typeof mm.extractRawText === 'function') finish(null, mm);
        else tryNext();
      };
      s.onerror = function() { tryNext(); };
      document.head.appendChild(s);
    }
    tryNext();
  }

  function compactDecodedLegacyDocText(source) {
    var s = String(source || '');
    var allowedExtra = '\u2116\"\u00ab\u00bb.,:;()-/+@_';
    var runs = [];
    var cur = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (/[^\x00-\x1F\x7F]/.test(ch) && (/[A-Za-z\u0400-\u04FF0-9\s]/.test(ch) || allowedExtra.indexOf(ch) >= 0)) cur.push(ch);
      else {
        if (cur.length >= 4) runs.push(cur.join(''));
        cur = [];
      }
    }
    if (cur.length >= 4) runs.push(cur.join(''));
    return runs.map(function(part) { return part.replace(/\s+/g, ' ').trim(); })
      .filter(function(part) { return part.length > 3 && (/[A-Za-z\u0400-\u04FF]/.test(part) || /\d{5,}/.test(part)); })
      .join('\n');
  }

  function extractTextFromLegacyDoc(arrayBuffer) {
    var decoders = ['utf-16le', 'windows-1251', 'utf-8'];
    var parts = [];
    decoders.forEach(function(encoding) {
      try {
        var decoded = new TextDecoder(encoding).decode(arrayBuffer || new ArrayBuffer(0));
        var compact = compactDecodedLegacyDocText(decoded);
        if (compact) parts.push(compact);
      } catch (e) {}
    });
    return parts.join('\n');
  }

  function loadExtractionScriptFromList(urls, isReady, cb, message) {
    if (isReady()) {
      cb(null);
      return;
    }
    var idx = 0;
    var done = false;
    function finish(err) {
      if (done) return;
      done = true;
      cb(err || null);
    }
    function tryNext() {
      if (isReady()) {
        finish(null);
        return;
      }
      if (idx >= urls.length) {
        finish(new Error(message || 'Не удалось загрузить библиотеку обработки файла.'));
        return;
      }
      var s = document.createElement('script');
      s.src = urls[idx++];
      s.async = true;
      s.onload = function() { isReady() ? finish(null) : tryNext(); };
      s.onerror = function() { tryNext(); };
      document.head.appendChild(s);
    }
    tryNext();
  }

  function getPdfJs(cb) {
    loadExtractionScriptFromList(PDFJS_CDNS, function() {
      return !!(window.pdfjsLib && window.pdfjsLib.getDocument);
    }, function(err) {
      if (!err && window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      }
      cb(err, window.pdfjsLib || null);
    }, 'Не удалось загрузить PDF-распознавание. Попробуйте .docx, .txt или скрин.');
  }

  function getTesseract(cb) {
    loadExtractionScriptFromList(TESSERACT_CDNS, function() {
      return !!(window.Tesseract && window.Tesseract.recognize);
    }, function(err) {
      cb(err, window.Tesseract || null);
    }, 'Не удалось загрузить OCR для картинки. Попробуйте текстовый файл.');
  }

  function extractTextFromPdfByOcr(pdf, callback) {
    getTesseract(function(err, tesseract) {
      if (err || !tesseract) {
        callback(err || new Error('В PDF не найден текстовый слой, а OCR недоступен.'));
        return;
      }
      var jobs = [];
      for (var pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
        jobs.push(pdf.getPage(pageNo).then(function(page) {
          var viewport = page.getViewport({ scale: 2 });
          var canvas = document.createElement('canvas');
          var ctx = canvas.getContext('2d');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function() {
            return tesseract.recognize(canvas, 'rus+eng').then(function(result) {
              return result && result.data ? result.data.text || '' : '';
            });
          });
        }));
      }
      Promise.all(jobs).then(function(pages) {
        callback(null, pages.join('\n').trim());
      }).catch(function(e) {
        callback(e);
      });
    });
  }

  function extractTextFromPdfArrayBuffer(arrayBuffer, callback) {
    getPdfJs(function(err, pdfjsLib) {
      if (err || !pdfjsLib) {
        callback(err || new Error('PDF-распознавание недоступно.'));
        return;
      }
      pdfjsLib.getDocument({ data: arrayBuffer }).promise.then(function(pdf) {
        var jobs = [];
        for (var pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
          jobs.push(pdf.getPage(pageNo).then(function(page) {
            return page.getTextContent().then(function(content) {
              return (content.items || []).map(function(item) { return item.str || ''; }).join('\n');
            });
          }));
        }
        return Promise.all(jobs).then(function(pages) {
          var text = pages.join('\n').replace(/\n{3,}/g, '\n\n').trim();
          if (text) {
            callback(null, text);
            return;
          }
          extractTextFromPdfByOcr(pdf, callback);
        });
      }).catch(function(e) {
        callback(e);
      });
    });
  }

  function extractTextFromImageFile(file, callback) {
    getTesseract(function(err, tesseract) {
      if (err || !tesseract) {
        callback(err || new Error('OCR недоступен.'));
        return;
      }
      tesseract.recognize(file, 'rus+eng').then(function(result) {
        var text = result && result.data ? result.data.text : '';
        callback(null, text || '');
      }).catch(function(e) {
        callback(e);
      });
    });
  }

  function readFileAsText(file, callback) {
    var reader = new FileReader();
    reader.onload = function() { callback(null, reader.result); };
    reader.onerror = function() { callback(new Error('Не удалось прочитать файл')); };
    var lowerName = String(file && file.name || '').toLowerCase();
    var fileType = String(file && file.type || '').toLowerCase();
    if (lowerName.endsWith('.txt')) {
      reader.readAsText(file, 'UTF-8');
    } else if (lowerName.endsWith('.docx')) {
      getMammoth(function(err, mammoth) {
        if (err || !mammoth) {
          callback(err || new Error('Библиотека mammoth недоступна. Обновите страницу.'));
          return;
        }
        reader.onload = function() {
          mammoth.extractRawText({ arrayBuffer: reader.result }).then(function(r) {
            callback(null, r.value);
          }).catch(function(e) { callback(e); });
        };
        reader.readAsArrayBuffer(file);
      });
    } else if (lowerName.endsWith('.doc')) {
      reader.onload = function() {
        callback(null, extractTextFromLegacyDoc(reader.result));
      };
      reader.readAsArrayBuffer(file);
    } else if (lowerName.endsWith('.pdf') || fileType === 'application/pdf') {
      reader.onload = function() {
        extractTextFromPdfArrayBuffer(reader.result, callback);
      };
      reader.readAsArrayBuffer(file);
    } else if (/^image\//.test(fileType) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lowerName)) {
      extractTextFromImageFile(file, callback);
    } else {
      reader.readAsText(file, 'UTF-8');
    }
  }
  function getHtml2Pdf(cb) {
    var h = (typeof window !== 'undefined' && window.html2pdf) || (typeof html2pdf !== 'undefined' ? html2pdf : null);
    if (typeof h === 'function') {
      cb(null, h);
      return;
    }
    var idx = 0;
    var done = false;
    function finish(err, fn) {
      if (done) return;
      done = true;
      cb(err, fn || null);
    }
    function tryNext() {
      if (idx >= HTML2PDF_CDNS.length) {
        finish(new Error('Не удалось загрузить модуль PDF. Проверьте интернет.'), null);
        return;
      }
      var src = HTML2PDF_CDNS[idx++];
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function() {
        var fn = window.html2pdf;
        if (typeof fn === 'function') finish(null, fn);
        else tryNext();
      };
      s.onerror = function() { tryNext(); };
      document.head.appendChild(s);
    }
    tryNext();
  }
  function loadScriptFromList(urls, isReady, errorText, cb) {
    if (isReady()) {
      cb(null);
      return;
    }
    var idx = 0;
    var done = false;
    function finish(err) {
      if (done) return;
      done = true;
      cb(err || null);
    }
    function tryNext() {
      if (isReady()) {
        finish(null);
        return;
      }
      if (idx >= urls.length) {
        finish(new Error(errorText));
        return;
      }
      var src = urls[idx++];
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function() {
        if (isReady()) finish(null);
        else tryNext();
      };
      s.onerror = function() { tryNext(); };
      document.head.appendChild(s);
    }
    tryNext();
  }
  function getPdfRenderDeps(cb) {
    function html2canvasReady() {
      return !!((typeof window !== 'undefined' && window.html2canvas) || (typeof html2canvas !== 'undefined' ? html2canvas : null));
    }
    function jsPdfReady() {
      return !!((typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF) ||
        (typeof window !== 'undefined' && window.jsPDF) ||
        (typeof jsPDF !== 'undefined' ? jsPDF : null));
    }
    function finish() {
      var html2canvasFn = (typeof window !== 'undefined' && window.html2canvas) || (typeof html2canvas !== 'undefined' ? html2canvas : null);
      var jsPdfCtor = (typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF) ||
        (typeof window !== 'undefined' && window.jsPDF) ||
        (typeof jsPDF !== 'undefined' ? jsPDF : null);
      if (typeof html2canvasFn === 'function' && typeof jsPdfCtor === 'function') cb(null, html2canvasFn, jsPdfCtor);
      else cb(new Error('Модуль PDF недоступен'));
    }
    loadScriptFromList(HTML2CANVAS_CDNS, html2canvasReady, 'Не удалось загрузить html2canvas для PDF', function(errCanvas) {
      if (errCanvas) {
        cb(errCanvas);
        return;
      }
      loadScriptFromList(JSPDF_CDNS, jsPdfReady, 'Не удалось загрузить jsPDF для PDF', function(errPdf) {
        if (errPdf) {
          cb(errPdf);
          return;
        }
        finish();
      });
    });
  }

  function renderContractForm(container, onGenerate, onClear) {
    var serviceTermBinding = window.CrmSoldProjects && window.CrmSoldProjects.captureContractContext();
    var clientDataBinding = window.ContractClientSync && window.ContractClientSync.capture();
    var state = {
      fio: '',
      companyName: '',
      fullName: '',
      shortName: '',
      legalAddress: '',
      postalAddress: '',
      actualAddress: '',
      ceo: '',
      contacts: '',
      phone: '',
      email: '',
      inn: '',
      kpp: '',
      ogrn: '',
      account: '',
      bank: '',
      bik: '',
      corrAccount: '',
      passport: '',
      startDate: '',
      endDate: '',
      daysCreate: '',
      daysManage: '',
      cost: '',
      executorKey: 'filipp',
      headerGender: 'm'
    };

    var _contractScreenshots = [];
    var contractDraftSaveTimer = null;

    function scheduleContractDraftSave() {
      clearTimeout(contractDraftSaveTimer);
      contractDraftSaveTimer = setTimeout(function() {
        if (!container.isConnected) return;
        saveContractDraft(getFormData(), clientDataBinding);
      }, 120);
    }

    function saveContractDraftNow() {
      clearTimeout(contractDraftSaveTimer);
      if (!container.isConnected) return;
      saveContractDraft(getFormData(), clientDataBinding);
    }

    function getFormData() {
      var d = {};
      var manualFioEl = document.getElementById('contract-manual-fio');
      var hiddenFioEl = document.getElementById('contract-fio');
      if (manualFioEl && hiddenFioEl) hiddenFioEl.value = manualFioEl.value.trim();
      ['fio', 'fullName', 'shortName', 'legalAddress', 'postalAddress', 'actualAddress', 'ceo', 'contacts', 'phone', 'email', 'inn', 'kpp', 'ogrn', 'account', 'bank', 'bik', 'corrAccount', 'passport', 'startDate', 'endDate', 'daysCreate', 'daysManage', 'cost', 'soldCount', 'extraServices', 'packageName', 'executorKey', 'headerGender', 'appendixEnabled', 'packagingEnabled', 'infographicEnabled', 'infographicPower', 'botEnabled', 'extraManageEnabled', 'extraManageDays', 'scriptsEnabled'].forEach(function(k) {
        var el = document.getElementById('contract-' + k);
        if (!el) { d[k] = ''; return; }
        if (el.type === 'checkbox') d[k] = el.checked ? '1' : '0';
        else d[k] = (el.value || '').trim();
      });
      if (!d.headerGender) d.headerGender = 'm';
      if (!d.executorKey) d.executorKey = 'filipp';
      d.cost = String(normalizeMoneyValue(d.cost || '50000') || 0);
      d.companyName = d.fullName || d.fio;
      d.clientType = detectClientType(d);
      d.screenshots = (_contractScreenshots || []).slice();
      return d;
    }

    function setFormData(d) {
      if (!d) return;
      Object.keys(d).forEach(function(k) {
        if (k === 'screenshots') {
          _contractScreenshots = Array.isArray(d[k]) ? d[k].slice() : [];
          renderContractScreenshots();
          return;
        }
        var el = document.getElementById('contract-' + k);
        if (!el || d[k] === undefined) return;
        if (el.type === 'checkbox') el.checked = String(d[k]) === '1' || d[k] === true;
        else el.value = d[k];
      });
      var manualFioEl = document.getElementById('contract-manual-fio');
      var hiddenFioEl = document.getElementById('contract-fio');
      if (manualFioEl && hiddenFioEl) manualFioEl.value = hiddenFioEl.value || '';
    }

    function applyParsed(parsed) {
      var fioEl = document.getElementById('contract-fio');
      var manualFioEl = document.getElementById('contract-manual-fio');
      var fioVal = parsed.fio || parsed.shortName || parsed.fullName || '';
      if (fioEl && fioVal) fioEl.value = fioVal;
      if (manualFioEl && fioVal) manualFioEl.value = fioVal;
      ['fullName', 'shortName', 'legalAddress', 'postalAddress', 'actualAddress', 'ceo', 'contacts', 'phone', 'email', 'kpp'].forEach(function(k) {
        var el = document.getElementById('contract-' + k);
        if (el && parsed[k]) el.value = parsed[k];
      });
      if (parsed.inn) document.getElementById('contract-inn').value = parsed.inn;
      if (parsed.ogrn) document.getElementById('contract-ogrn').value = parsed.ogrn;
      if (parsed.account) document.getElementById('contract-account').value = parsed.account;
      if (parsed.bank) document.getElementById('contract-bank').value = parsed.bank;
      if (parsed.bik) document.getElementById('contract-bik').value = parsed.bik;
      if (parsed.corrAccount) document.getElementById('contract-corrAccount').value = parsed.corrAccount;
      if (parsed.passport) document.getElementById('contract-passport').value = parsed.passport;
      scheduleContractDraftSave();
    }

    function escHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function updateParsedRequisiteFields(fieldsCsv, value) {
      var fields = String(fieldsCsv || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
      var v = String(value || '').trim();
      fields.forEach(function(field) {
        if (field === 'innKpp') {
          var m = v.match(/(\d{10,12})\D+(\d{9})/);
          if (m) {
            var innEl = document.getElementById('contract-inn');
            var kppEl = document.getElementById('contract-kpp');
            if (innEl) innEl.value = m[1];
            if (kppEl) kppEl.value = m[2];
          }
          return;
        }
        var el = document.getElementById('contract-' + field);
        if (el) el.value = v;
      });
      if (fields.indexOf('fullName') >= 0 || fields.indexOf('shortName') >= 0 || fields.indexOf('fio') >= 0) {
        var shortEl = document.getElementById('contract-shortName');
        var fullEl = document.getElementById('contract-fullName');
        var fioEl = document.getElementById('contract-fio');
        var manualFioEl = document.getElementById('contract-manual-fio');
        var name = String((shortEl && shortEl.value) || (fullEl && fullEl.value) || (fioEl && fioEl.value) || v || '').trim();
        if (fioEl) fioEl.value = name;
        if (manualFioEl) manualFioEl.value = name;
        if (typeof refreshClientCaption === 'function') refreshClientCaption();
      }
      if (typeof setSecondaryVisible === 'function') setSecondaryVisible(true);
    }

    function renderParsedRequisites(parsed) {
      var box = document.getElementById('contractParsedRequisites');
      if (!box) return;
      parsed = parsed || {};
      var displayName = parsed.shortName || parsed.fio || parsed.fullName || '';
      var rows = [
        { label: 'Название / ФИО', value: displayName, fields: ['shortName', 'fio'] },
        { label: 'Полное наименование', value: parsed.fullName || '', fields: ['fullName'] },
        { label: 'ИНН', value: parsed.inn || '', fields: ['inn'] },
        { label: 'КПП', value: parsed.kpp || '', fields: ['kpp'] },
        { label: 'ОГРН / ОГРНИП', value: parsed.ogrn || '', fields: ['ogrn'] },
        { label: 'Расчетный счет', value: parsed.account || '', fields: ['account'] },
        { label: 'Банк', value: parsed.bank || '', fields: ['bank'] },
        { label: 'БИК банка', value: parsed.bik || '', fields: ['bik'] },
        { label: 'Корреспондентский счет', value: parsed.corrAccount || '', fields: ['corrAccount'] },
        { label: 'Юридический адрес', value: parsed.legalAddress || '', fields: ['legalAddress'] },
        { label: 'Фактический адрес', value: parsed.actualAddress || '', fields: ['actualAddress'] },
        { label: 'Руководитель', value: parsed.ceo || '', fields: ['ceo'] },
        { label: 'Телефон', value: parsed.phone || '', fields: ['phone'] },
        { label: 'E-mail', value: parsed.email || '', fields: ['email'] }
      ];
      box.style.display = 'block';
      box.innerHTML = '<div class="contract-parsed-title">Реквизиты заказчика · можно исправить вручную</div><table class="contract-parsed-table"><tbody>' +
        rows.map(function(r) {
          var fieldsAttr = escHtml((r.fields || []).join(','));
          return '<tr><td>' + escHtml(r.label) + '</td><td><input type="text" class="contract-parsed-input" data-fields="' + fieldsAttr + '" value="' + escHtml(r.value) + '" placeholder="Введите вручную"></td></tr>';
        }).join('') +
        '</tbody></table>';
      box.querySelectorAll('.contract-parsed-input').forEach(function(inp) {
        inp.addEventListener('input', function() {
          updateParsedRequisiteFields(inp.getAttribute('data-fields'), inp.value);
        });
      });
    }

    var html = '<div class="contract-form-wrap">' +
      '<div class="contract-toolbar">' +
      '<div class="contract-ai-line">' +
      '<button type="button" class="contract-toolbar-btn contract-ai-upload-btn" onclick="document.getElementById(\'contract-file-inp\').click()">📄 Загрузить реквизиты</button>' +
      '<input type="file" id="contract-file-inp" accept=".txt,.doc,.docx,.pdf,image/png,image/jpeg,image/jpg,image/webp,image/bmp" style="display:none">' +
      '<input type="text" id="contract-manual-fio" class="contract-ai-input contract-manual-fio" autocomplete="name" placeholder="ФИО заказчика">' +
      '</div>' +
      '<div class="contract-toolbar-row contract-toolbar-row-secondary" id="contractToolbarSecondary" style="display:none">' +
      '<button type="button" class="btn-gen contract-toolbar-btn" style="width:auto;min-width:0;flex:0 0 auto;display:inline-flex;padding:6px 12px;margin:0;border-radius:8px" onclick="window.__contractGenerate&&window.__contractGenerate({recordServiceTerm:true})"><span>&#9889;</span> Сгенерировать договор</button>' +
      '<div class="contract-mobile-tools" title="Мобильный зум и точное касание">' +
      '<button type="button" class="contract-mobile-tool-btn" onclick="window.__contractPreviewZoom&&window.__contractPreviewZoom(-0.1)">−</button>' +
      '<button type="button" class="contract-mobile-tool-btn contract-mobile-zoom-label" onclick="window.__contractPreviewZoom&&window.__contractPreviewZoom(0,true)" id="contractPreviewZoomLabel">100%</button>' +
      '<button type="button" class="contract-mobile-tool-btn" onclick="window.__contractPreviewZoom&&window.__contractPreviewZoom(0.1)">+</button>' +
      '<button type="button" class="contract-mobile-tool-btn" onclick="window.__contractToggleTouchLens&&window.__contractToggleTouchLens()" id="contractTouchLensBtn">🎯</button>' +
      '</div>' +
      '<div class="contract-gender-switch" id="contractGenderSwitch" title="Выбор картинки в шапке">' +
      '<button type="button" class="contract-gender-btn on" data-gender="m">👨 M</button>' +
      '<button type="button" class="contract-gender-btn" data-gender="f">👩 Ж</button>' +
      '</div>' +
      '<input type="hidden" id="contract-headerGender" value="m">' +
      '<button type="button" class="contract-toolbar-btn contract-btn-savew" id="contractDownloadLocalBtn" onclick="window.__contractDownloadLocal&&window.__contractDownloadLocal()">⬇ Скачать договор + приложение</button>' +
      '<button type="button" class="contract-toolbar-btn contract-btn-savew" id="contractSaveWBtn" style="display:none" onclick="window.__contractSaveW&&window.__contractSaveW()">🟦 Сохранить в W</button>' +
      '<button type="button" class="contract-toolbar-btn contract-btn-pdf" id="contractSavePdfBtn" onclick="window.__contractSavePdf&&window.__contractSavePdf()">📕 Сохранить 2 PDF</button>' +
      '<button type="button" class="contract-toolbar-btn contract-btn-pdf" id="contractDownloadPdfBtn" style="display:none" onclick="window.__contractDownloadPdf&&window.__contractDownloadPdf()">⬇ Скачать PDF</button>' +
      '<button type="button" class="contract-toolbar-btn contract-btn-clear" onclick="window.__contractClear&&window.__contractClear()">Очистить</button>' +
      '<span class="contract-save-status" id="contractSaveStatus"></span>' +
      '<span class="contract-save-status" id="contractClientSyncStatus" role="status" aria-live="polite"></span>' +
      '<span class="contract-save-status" id="contractTermSyncStatus" role="status" aria-live="polite"></span>' +
      '</div>' +
      '</div>' +
      '<div class="contract-form">' +
      '<div class="contract-form-section contract-requisites-section">' +
      '<input type="hidden" id="contract-fio">' +
      '<input type="hidden" id="contract-fullName">' +
      '<input type="hidden" id="contract-shortName">' +
      '<input type="hidden" id="contract-legalAddress">' +
      '<input type="hidden" id="contract-postalAddress">' +
      '<input type="hidden" id="contract-actualAddress">' +
      '<input type="hidden" id="contract-ceo">' +
      '<input type="hidden" id="contract-contacts">' +
      '<input type="hidden" id="contract-phone">' +
      '<input type="hidden" id="contract-email">' +
      '<input type="hidden" id="contract-inn">' +
      '<input type="hidden" id="contract-kpp">' +
      '<input type="hidden" id="contract-ogrn">' +
      '<input type="hidden" id="contract-account">' +
      '<input type="hidden" id="contract-bank">' +
      '<input type="hidden" id="contract-bik">' +
      '<input type="hidden" id="contract-corrAccount">' +
      '<input type="hidden" id="contract-passport">' +
      '<input type="hidden" id="contract-packageName">' +
      '<div class="contract-parsed-wrap" id="contractParsedRequisites"></div>' +
      '</div>' +
      '<div class="contract-extra-panel">' +
      '<h4 class="contract-form-title">Дополнительные параметры договора</h4>' +
      '<p class="contract-extra-hint">Стратегия продажи, скриншоты, кол-во объявлений и доп. услуги для приложения</p>' +
      '<div class="contract-form-grid">' +
      '<div class="fg" style="grid-column:1/-1"><label>Исполнитель по договору</label><select id="contract-executorKey"><option value="filipp" selected>ИП Шинков Филипп</option><option value="regina">ИП Константинова Регина</option></select></div>' +
      '<div class="fg" style="grid-column:1/-1"><label>Пакет из сохраненного КП</label><select id="contract-kpPackage"><option value="">Не выбран</option></select></div>' +
      '<div class="fg"><label>Дата начала работ</label><input type="date" id="contract-startDate"></div>' +
      '<div class="fg"><label>Дата окончания работ</label><input type="date" id="contract-endDate"></div>' +
      '<div class="fg"><label>Дней на создание рекламы</label><input type="number" id="contract-daysCreate" placeholder="12" min="1"></div>' +
      '<div class="fg"><label>Дней ведения рекламы</label><input type="number" id="contract-daysManage" placeholder="30" min="1"></div>' +
      '<div class="fg"><label>Стоимость договора, руб.</label><input type="number" id="contract-cost" placeholder="50000" min="0"></div>' +
      '<div class="fg"><label>Кол-во проданных объявлений</label><input type="number" id="contract-soldCount" placeholder="5" min="0"></div>' +
      '</div>' +
      '<div class="contract-appendix-toggle">' +
      '<label class="contract-appendix-main-label"><input type="checkbox" id="contract-appendixEnabled" checked> 📎 Добавить Приложение к договору</label>' +
      '</div>' +
      '<div class="contract-form-grid contract-appendix-grid" style="margin-top:8px">' +
      '<div class="fg contract-appendix-item"><label class="contract-appendix-item-label"><input type="checkbox" id="contract-packagingEnabled" checked> 🎁 Упаковка</label><div class="contract-appendix-sub">MAX + Расширенный тарифы</div></div>' +
      '<div class="fg contract-appendix-item"><label class="contract-appendix-item-label"><input type="checkbox" id="contract-infographicEnabled" checked> 🖼️ Инфографика</label><div class="contract-appendix-row"><span class="contract-appendix-sub">Сила:</span><select id="contract-infographicPower"><option value="1-я картинка">1-я картинка</option><option value="3/10" selected>3/10</option><option value="5/10">5/10</option><option value="10/10">10/10</option></select></div></div>' +
      '<div class="fg contract-appendix-item"><label class="contract-appendix-item-label"><input type="checkbox" id="contract-botEnabled" checked> 🤖 Бот</label><div class="contract-appendix-sub">Воронка + бонус закреп</div></div>' +
      '<div class="fg contract-appendix-item"><label class="contract-appendix-item-label"><input type="checkbox" id="contract-extraManageEnabled" checked> ⏱️ Доп. время ведения</label><div class="contract-appendix-row"><span class="contract-appendix-sub">Дней:</span><input type="number" id="contract-extraManageDays" placeholder="0" min="0" value="0"></div></div>' +
      '<div class="fg contract-appendix-item"><label class="contract-appendix-item-label"><input type="checkbox" id="contract-scriptsEnabled" checked> 📘 Скрипты + анализ ЦА + ресерч</label><div class="contract-appendix-sub">Готовый PDF-блок</div></div>' +
      '</div>' +
      '<div class="fg contract-extra-services-wrap"><label>Доп. услуги для приложения</label><textarea id="contract-extraServices" placeholder="Фотосъёмка, инфографика, доп. продвижение..." rows="2"></textarea></div>' +
      '<div class="contract-screenshots-zone">' +
      '<div class="contract-screenshots-drop" id="contract-screenshots-drop">' +
      '<span class="contract-screenshots-drop-icon">📷</span>' +
      '<span>Перетащите скриншоты стратегии (png, jpg)</span>' +
      '</div>' +
      '<input type="file" id="contract-screenshots-inp" accept="image/png,image/jpeg,image/jpg,image/webp" multiple style="display:none">' +
      '<div class="contract-screenshots-list" id="contract-screenshots-list"></div>' +
      '</div></div></div></div>';

    container.innerHTML = html;

    var kpPackageSelect = document.getElementById('contract-kpPackage');
    var savedKpRecords = [];
    function folderIdFromAny(value) {
      var text = String(value || '').trim();
      if (!text) return '';
      var m = text.match(/\/folders\/([a-zA-Z0-9_-]+)/) || text.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      return m ? m[1] : (/^[a-zA-Z0-9_-]{12,}$/.test(text) ? text : '');
    }
    function activeContractClient() {
      try {
        var ac = null;
        if (typeof window.__goalsGetActiveClient === 'function') ac = window.__goalsGetActiveClient();
        if (!ac && typeof getActiveClient === 'function') ac = getActiveClient();
        if (!ac && typeof window._activeClient !== 'undefined') ac = window._activeClient;
        return ac || null;
      } catch (e) {
        return null;
      }
    }
    function activeClientFolderId() {
      try {
        var ac = activeContractClient();
        return folderIdFromAny(ac && (ac.folderId || ac.folder_id || ac.drive_folder_id || ac.folderLink || ac.driveFolderUrl || ac.folderUrl || ac.crmClientId));
      } catch (e) {
        return '';
      }
    }
    function normalizedClientName(value) {
      return String(value || '').toLowerCase().replace(/[^0-9a-zа-яё]+/gi, ' ').replace(/\s+/g, ' ').trim();
    }
    function readSavedKpPackageMapFallback() {
      var key = 'avito_kp_saved_client_packages_v1';
      var merged = {};
      function readRaw(raw) {
        try {
          var parsed = JSON.parse(raw || '{}');
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (e) {
          return {};
        }
      }
      function mergeMap(map) {
        Object.keys(map || {}).forEach(function(id) {
          if (!Array.isArray(map[id])) return;
          merged[id] = dedupeSavedKpRecords((merged[id] || []).concat(map[id]));
        });
      }
      try { mergeMap(readRaw(localStorage.getItem(key) || '')); } catch (e1) {}
      try {
        var target = window.AVITOLOG_BACKEND_STORAGE_TARGET;
        var prefix = typeof window.AVITOLOG_BACKEND_STORAGE_PREFIX === 'string' ? window.AVITOLOG_BACKEND_STORAGE_PREFIX : '';
        if (target) mergeMap(readRaw(target.getItem(prefix + key) || ''));
      } catch (e2) {}
      try {
        var prefix2 = typeof window.AVITOLOG_BACKEND_STORAGE_PREFIX === 'string' ? window.AVITOLOG_BACKEND_STORAGE_PREFIX : '';
        if (prefix2) mergeMap(readRaw(localStorage.getItem(prefix2 + key) || ''));
      } catch (e3) {}
      return merged;
    }
    function dedupeSavedKpRecords(records) {
      var seen = {};
      return (records || []).filter(function(record) {
        var key = [record && record.folderId, record && record.savedAt, record && record.imageName].join('|');
        if (seen[key]) return false;
        seen[key] = true;
        return true;
      });
    }
    function collectSavedKpRecordsFromJson(parsed, folderId) {
      var out = [];
      function pushRecord(record) {
        if (!record || typeof record !== 'object' || !Array.isArray(record.packages) || !record.packages.length) return;
        record.folderId = record.folderId || folderId || '';
        out.push(record);
      }
      pushRecord(parsed);
      if (Array.isArray(parsed)) parsed.forEach(pushRecord);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.keys(parsed).forEach(function(key) {
          if (Array.isArray(parsed[key])) parsed[key].forEach(pushRecord);
        });
      }
      return out;
    }
    var driveSavedKpCache = {};
    var driveSavedKpLoading = {};
    async function loadSavedKpPackagesFromDrive(folderId) {
      folderId = folderIdFromAny(folderId);
      if (!folderId || driveSavedKpLoading[folderId]) return [];
      if (Array.isArray(driveSavedKpCache[folderId])) return driveSavedKpCache[folderId].slice();
      if (typeof driveListFolderItems !== 'function' || typeof driveGetFileContent !== 'function') return [];
      driveSavedKpLoading[folderId] = true;
      var found = [];
      try {
        var items = await driveListFolderItems(folderId);
        var jsonFiles = (items || []).filter(function(item) {
          var name = String(item && item.name || '').toLowerCase();
          var mime = String(item && item.mimeType || '').toLowerCase();
          return item && item.id && (name.slice(-5) === '.json' || mime.indexOf('json') >= 0);
        }).slice(0, 20);
        for (var i = 0; i < jsonFiles.length; i++) {
          var text = await driveGetFileContent(jsonFiles[i].id, jsonFiles[i].mimeType);
          if (!text) continue;
          try {
            found = found.concat(collectSavedKpRecordsFromJson(JSON.parse(text), folderId));
          } catch (parseError) {}
        }
        found = dedupeSavedKpRecords(found);
        driveSavedKpCache[folderId] = found;
        return found.slice();
      } catch (e) {
        console.warn('Contract saved KP Drive fallback failed', e);
        return [];
      } finally {
        driveSavedKpLoading[folderId] = false;
      }
    }
    function renderSavedKpPackageOptions() {
      var previousValue = kpPackageSelect.value;
      var options = ['<option value="">Не выбран</option>'];
      savedKpRecords.forEach(function(record, recordIndex) {
        (record.packages || []).forEach(function(pkg, packageIndex) {
          var label = (pkg.name || ('Пакет ' + (packageIndex + 1))) + ' · ' + (pkg.limit || pkg.quantity || '') + ' · ' + (pkg.work || pkg.price || '');
          options.push('<option value="' + recordIndex + ':' + packageIndex + '">' + escHtml(label) + '</option>');
        });
      });
      kpPackageSelect.innerHTML = options.join('');
      if (previousValue && Array.prototype.some.call(kpPackageSelect.options, function(opt) { return opt.value === previousValue; })) {
        kpPackageSelect.value = previousValue;
      }
    }
    function packagePrice(pkg) {
      var values = String((pkg && (pkg.work || pkg.price || pkg.priceRub || pkg.priceLine)) || '').match(/\d[\d\s]*/g) || [];
      return values.length ? normalizeMoneyValue(values[0]) : 0;
    }
    function packageLimit(pkg) {
      if (pkg && (pkg.unlimited || /без\s+огранич/i.test(String(pkg.limit || '')))) return 0;
      var m = String((pkg && (pkg.limit || pkg.quantity || pkg.adsCount)) || '').match(/\d[\d\s]*/);
      return m ? normalizeMoneyValue(m[0]) : 0;
    }
    function applySavedKpPackage(pkg) {
      if (!pkg) return;
      var items = Array.isArray(pkg.items) ? pkg.items : String(pkg.items || pkg.lines || pkg.text || '').split('\n').filter(Boolean);
      var packageNameEl = document.getElementById('contract-packageName');
      if (packageNameEl) packageNameEl.value = pkg.name || '';
      var joined = items.join('\n').toLowerCase();
      if (costEl) costEl.value = String(packagePrice(pkg) || costEl.value || '');
      var soldEl = document.getElementById('contract-soldCount');
      if (soldEl) soldEl.value = String(packageLimit(pkg) || '');
      if (packagingEnabledEl) packagingEnabledEl.checked = /(дизайн магазина|упаковк|баннер)/i.test(joined);
      if (infographicEnabledEl) infographicEnabledEl.checked = /инфограф/i.test(joined);
      if (botEnabledEl) botEnabledEl.checked = /(бот|автоответ|воронк)/i.test(joined);
      if (scriptsEnabledEl) scriptsEnabledEl.checked = /(скрипт|анализ.*ца|ресерч)/i.test(joined);
      var extraDays = joined.match(/\+(\d+)\s*дн/);
      if (extraManageEnabledEl) extraManageEnabledEl.checked = !!extraDays;
      if (extraManageDaysEl) extraManageDaysEl.value = extraDays ? extraDays[1] : '0';
      var extraEl = document.getElementById('contract-extraServices');
      if (extraEl) extraEl.value = items.filter(function(line) {
        var text = String(line || '');
        return /^\s*🎁/.test(text) && !/(инфограф|дизайн магазина|автоответ|бот|дн(?:ей|я) ведения|скрипт|анализ.*ца|ресерч)/i.test(text);
      }).join('\n');
      syncAppendixOptionsState();
      scheduleContractDraftSave();
    }
    function loadSavedKpPackages() {
      if (!kpPackageSelect) return;
      var folderId = activeClientFolderId();
      var activeClient = activeContractClient();
      try {
        savedKpRecords = folderId && typeof window.__getSavedKpPackagesForClient === 'function'
          ? window.__getSavedKpPackagesForClient(folderId)
          : [];
      } catch (e) {
        savedKpRecords = [];
      }
      if (!savedKpRecords.length) {
        var all = readSavedKpPackageMapFallback();
        var candidates = [
          folderId,
          activeClient && activeClient.folderId,
          activeClient && activeClient.folder_id,
          activeClient && activeClient.drive_folder_id,
          activeClient && activeClient.folderLink,
          activeClient && activeClient.crmClientId
        ].map(folderIdFromAny).filter(Boolean);
        var byFolder = [];
        candidates.forEach(function(id) {
          if (Array.isArray(all[id])) byFolder = byFolder.concat(all[id]);
        });
        savedKpRecords = dedupeSavedKpRecords(byFolder);
        if (!savedKpRecords.length && activeClient) {
          var names = [activeClient.company, activeClient.name, activeClient.contact_name]
            .map(normalizedClientName).filter(Boolean);
          Object.keys(all).forEach(function(key) {
            (Array.isArray(all[key]) ? all[key] : []).forEach(function(record) {
              if (names.indexOf(normalizedClientName(record && record.clientName)) !== -1) savedKpRecords.push(record);
            });
          });
          savedKpRecords = dedupeSavedKpRecords(savedKpRecords);
        }
        if (!savedKpRecords.length && typeof window.__getAllSavedKpPackageRecords === 'function') {
          var activeNames = activeClient ? [activeClient.company, activeClient.name, activeClient.contact_name]
            .map(normalizedClientName).filter(Boolean) : [];
          savedKpRecords = dedupeSavedKpRecords(window.__getAllSavedKpPackageRecords().filter(function(record) {
            var recFolder = folderIdFromAny(record && (record.folderId || record.folderLink || record.imageFileLink));
            if (folderId && recFolder === folderId) return true;
            return activeNames.indexOf(normalizedClientName(record && record.clientName)) !== -1;
          }));
        }
        if (!savedKpRecords.length && window.__lastSavedKpPackageRecord) {
          var last = window.__lastSavedKpPackageRecord;
          var lastFolder = folderIdFromAny(last && (last.folderId || last.folderLink || last.imageFileLink));
          var activeNames2 = activeClient ? [activeClient.company, activeClient.name, activeClient.contact_name]
            .map(normalizedClientName).filter(Boolean) : [];
          if ((folderId && lastFolder === folderId) || activeNames2.indexOf(normalizedClientName(last && last.clientName)) !== -1) {
            savedKpRecords = [last];
          }
        }
      }
      renderSavedKpPackageOptions();
      if (!savedKpRecords.length && folderId) {
        loadSavedKpPackagesFromDrive(folderId).then(function(records) {
          if (!records || !records.length || activeClientFolderId() !== folderId) return;
          savedKpRecords = dedupeSavedKpRecords(savedKpRecords.concat(records));
          renderSavedKpPackageOptions();
        });
      }
    }
    if (kpPackageSelect) {
      kpPackageSelect.addEventListener('change', function() {
        var parts = String(kpPackageSelect.value || '').split(':');
        if (parts.length !== 2) return;
        var record = savedKpRecords[parseInt(parts[0], 10)];
        var pkg = record && record.packages ? record.packages[parseInt(parts[1], 10)] : null;
        applySavedKpPackage(pkg);
      });
    }
    loadSavedKpPackages();
    setTimeout(loadSavedKpPackages, 250);
    setTimeout(loadSavedKpPackages, 900);
    setTimeout(loadSavedKpPackages, 1800);
    document.addEventListener('avitolog:storage-write', function(event) {
      if (event && event.detail && event.detail.key === 'avito_kp_saved_client_packages_v1') loadSavedKpPackages();
    });
    document.addEventListener('avitolog:backend-remote-applied', function(event) {
      var keys = event && event.detail && event.detail.keys;
      if (!Array.isArray(keys) || keys.indexOf('avito_kp_saved_client_packages_v1') !== -1) loadSavedKpPackages();
    });
    document.addEventListener('avitolog:active-client-changed', loadSavedKpPackages);
    window.__contractReloadSavedKpPackages = loadSavedKpPackages;

    var today = new Date();
    var pad2 = function(n) { return (n < 10 ? '0' : '') + n; };
    var todayStr = today.getFullYear() + '-' + pad2(today.getMonth() + 1) + '-' + pad2(today.getDate());
    var startEl = document.getElementById('contract-startDate');
    var daysCreateEl = document.getElementById('contract-daysCreate');
    var daysManageEl = document.getElementById('contract-daysManage');
    var endEl = document.getElementById('contract-endDate');
    var costEl = document.getElementById('contract-cost');
    var savedContractDraft = loadContractDraft(clientDataBinding);
    var rememberedClientData = clientDataBinding && window.ContractClientSync && typeof window.ContractClientSync.read === 'function' && window.ContractClientSync.read(clientDataBinding);
    if (rememberedClientData && Object.keys(rememberedClientData).length) {
      setFormData(rememberedClientData);
      var rememberedName = document.getElementById('contract-manual-fio');
      if (rememberedName && !rememberedName.value) rememberedName.value = rememberedClientData.shortName || rememberedClientData.fullName || rememberedClientData.companyName || '';
    }
    if (savedContractDraft) {
      setFormData(savedContractDraft);
    } else {
      if (startEl) startEl.value = todayStr;
      if (daysCreateEl && !daysCreateEl.value) daysCreateEl.value = '12';
      if (daysManageEl && !daysManageEl.value) daysManageEl.value = '30';
      if (costEl && !costEl.value) costEl.value = '50000';
    }
    renderParsedRequisites(getFormData());
    function recalcEndDate() {
      if (!startEl || !endEl) return;
      var s = String(startEl.value || '').trim();
      if (!s) return;
      var d1 = parseInt((daysCreateEl && daysCreateEl.value) || '12', 10);
      var d2 = parseInt((daysManageEl && daysManageEl.value) || '30', 10);
      if (!Number.isFinite(d1) || d1 < 0) d1 = 12;
      if (!Number.isFinite(d2) || d2 < 0) d2 = 30;
      var base = new Date(s + 'T00:00:00');
      if (isNaN(base.getTime())) return;
      base.setDate(base.getDate() + d1 + d2);
      endEl.value = base.getFullYear() + '-' + pad2(base.getMonth() + 1) + '-' + pad2(base.getDate());
    }
    if (startEl) startEl.addEventListener('input', recalcEndDate);
    if (daysCreateEl) daysCreateEl.addEventListener('input', recalcEndDate);
    if (daysManageEl) daysManageEl.addEventListener('input', recalcEndDate);
    if (!savedContractDraft) recalcEndDate();
    var appendixEnabledEl = document.getElementById('contract-appendixEnabled');
    var packagingEnabledEl = document.getElementById('contract-packagingEnabled');
    var infographicEnabledEl = document.getElementById('contract-infographicEnabled');
    var infographicPowerEl = document.getElementById('contract-infographicPower');
    var botEnabledEl = document.getElementById('contract-botEnabled');
    var extraManageEnabledEl = document.getElementById('contract-extraManageEnabled');
    var extraManageDaysEl = document.getElementById('contract-extraManageDays');
    var scriptsEnabledEl = document.getElementById('contract-scriptsEnabled');
    function setDisabled(el, disabled) {
      if (!el) return;
      el.disabled = !!disabled;
      el.style.opacity = disabled ? '0.55' : '';
      el.style.pointerEvents = disabled ? 'none' : '';
    }
    function syncAppendixOptionsState() {
      var on = appendixEnabledEl ? appendixEnabledEl.checked : true;
      setDisabled(packagingEnabledEl, !on);
      setDisabled(infographicEnabledEl, !on);
      setDisabled(botEnabledEl, !on);
      setDisabled(extraManageEnabledEl, !on);
      setDisabled(scriptsEnabledEl, !on);
      var infoOn = on && infographicEnabledEl && infographicEnabledEl.checked;
      setDisabled(infographicPowerEl, !infoOn);
      var extraOn = on && extraManageEnabledEl && extraManageEnabledEl.checked;
      setDisabled(extraManageDaysEl, !extraOn);
    }
    [appendixEnabledEl, infographicEnabledEl, extraManageEnabledEl].forEach(function(el) {
      if (el) el.addEventListener('change', syncAppendixOptionsState);
    });
    syncAppendixOptionsState();
    var secondaryToolbar = document.getElementById('contractToolbarSecondary');
    var fioEl = document.getElementById('contract-fio');
    var manualFioEl = document.getElementById('contract-manual-fio');
    function setSecondaryVisible(v) {
      if (secondaryToolbar) secondaryToolbar.style.display = v ? 'flex' : 'none';
    }
    function refreshClientCaption() {
      var fio = fioEl ? String(fioEl.value || '').trim() : '';
      if (fio) setSecondaryVisible(true);
    }
    if (fioEl) fioEl.addEventListener('input', refreshClientCaption);
    if (manualFioEl) {
      manualFioEl.addEventListener('paste', function(e) {
        var clip = e.clipboardData || (window && window.clipboardData);
        var raw = clip && clip.getData ? clip.getData('text') : '';
        if (!looksLikeRequisitesText(raw)) return;
        e.preventDefault();
        var parsed = parseRequisitesFromText(raw);
        applyParsed(parsed);
        renderParsedRequisites(parsed);
        var name = parsed.shortName || parsed.fullName || parsed.fio || '';
        if (name) {
          manualFioEl.value = name;
          if (fioEl) fioEl.value = name;
        }
        refreshClientCaption();
        window.__contractGenerate && window.__contractGenerate();
      });
    }
    refreshClientCaption();
    var genderInp = document.getElementById('contract-headerGender');
    var genderSwitch = document.getElementById('contractGenderSwitch');
    function setHeaderGender(val) {
      var v = (String(val || '').toLowerCase() === 'f') ? 'f' : 'm';
      if (genderInp) genderInp.value = v;
      if (genderSwitch) {
        genderSwitch.querySelectorAll('.contract-gender-btn').forEach(function(btn) {
          btn.classList.toggle('on', btn.getAttribute('data-gender') === v);
        });
      }
      scheduleContractDraftSave();
    }
    if (genderSwitch) {
      genderSwitch.querySelectorAll('.contract-gender-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
          setHeaderGender(btn.getAttribute('data-gender'));
        });
      });
    }
    setHeaderGender(savedContractDraft && savedContractDraft.headerGender ? savedContractDraft.headerGender : 'm');

    window.__contractRememberServiceTerm = function(data) {
      var status = document.getElementById('contractTermSyncStatus');
      if (!serviceTermBinding || !window.CrmSoldProjects) {
        if (status) status.textContent = 'Выберите сохранённого клиента для привязки срока запуска.';
        return Promise.resolve({ ok: false });
      }
      var request = window.CrmSoldProjects.rememberContractTerm(data, serviceTermBinding);
      if (status) status.textContent = 'Сохраняю срок запуска из договора…';
      return Promise.resolve(request).then(function(result) {
        if (!serviceTermBinding || !window.CrmSoldProjects || JSON.stringify(window.CrmSoldProjects.captureContractContext()) !== JSON.stringify(serviceTermBinding)) return result;
        var status = document.getElementById('contractTermSyncStatus');
        if (status) status.textContent = !result.ok ? 'Срок запуска не сохранён: ' + (result.error || 'проверьте привязку клиента и повторите сохранение договора.') : result.calendar === 'scheduled' ? 'Запуск через ' + result.days + ' дн. добавлен в календарь проекта.' : result.calendar === 'disabled' ? 'Срок запуска сохранён. Автозаполнение календаря выключено в настройках CRM.' : result.calendar === 'manual_calendar_preserved' ? 'Срок запуска сохранён; ручные даты календаря не изменены.' : 'Срок создания: ' + result.days + ' дн. Сохранён для запуска новых проектов.';
        return result;
      });
    };
    window.__contractRememberClientData = function(data) {
      var status = document.getElementById('contractClientSyncStatus');
      if (!clientDataBinding || !window.ContractClientSync) {
        if (status) status.textContent = 'Выберите сохранённого клиента: реквизиты пока не привязаны к карточке.';
        return Promise.resolve({ ok: false });
      }
      if (status) status.textContent = 'Сохраняю данные клиента в карточку…';
      return window.ContractClientSync.save(data, clientDataBinding).then(function(result) {
        if (JSON.stringify(window.ContractClientSync.capture()) === JSON.stringify(clientDataBinding)) {
          var currentStatus = document.getElementById('contractClientSyncStatus');
          if (currentStatus) currentStatus.textContent = result.ok ? 'Данные договора сохранены в карточке клиента.' : 'Реквизиты не сохранены: ' + result.error;
        }
        return result;
      });
    };
    var rememberServiceTerm = window.__contractRememberServiceTerm;
    var rememberClientData = window.__contractRememberClientData;
    window.__contractGenerate = function(options) {
      var d = getFormData();
      saveContractDraft(d, clientDataBinding);
      var fmt = function(x) {
        if (!x) return '';
        var parts = String(x).split('-');
        if (parts.length === 3) return parts[2] + '.' + parts[1] + '.' + parts[0];
        return x;
      };
      d.startDate = fmt(d.startDate) || d.startDate;
      d.endDate = fmt(d.endDate) || d.endDate;
      onGenerate(d);
      if (options && options.recordServiceTerm) {
        rememberServiceTerm(d).then(function() { return rememberClientData(d); });
      }
    };

    window.__contractClear = function() {
      clearContractDraft(clientDataBinding);
      ['fio', 'fullName', 'shortName', 'legalAddress', 'postalAddress', 'actualAddress', 'ceo', 'contacts', 'phone', 'email', 'inn', 'kpp', 'ogrn', 'account', 'bank', 'bik', 'corrAccount', 'passport', 'startDate', 'endDate', 'daysCreate', 'daysManage', 'cost', 'soldCount', 'extraServices'].forEach(function(k) {
        var el = document.getElementById('contract-' + k);
        if (el) el.value = '';
      });
      if (manualFioEl) manualFioEl.value = '';
      setHeaderGender('m');
      if (daysCreateEl) daysCreateEl.value = '12';
      if (daysManageEl) daysManageEl.value = '30';
      if (costEl) costEl.value = '50000';
      var executorKeyEl = document.getElementById('contract-executorKey');
      if (executorKeyEl) executorKeyEl.value = 'filipp';
      refreshClientCaption();
      setSecondaryVisible(false);
      _contractScreenshots = [];
      renderContractScreenshots();
      var startEl = document.getElementById('contract-startDate');
      if (startEl) startEl.value = todayStr;
      recalcEndDate();
      renderParsedRequisites({});
      onClear && onClear();
    };

    function renderContractScreenshots() {
      var list = document.getElementById('contract-screenshots-list');
      if (!list) return;
      if (!_contractScreenshots.length) {
        list.innerHTML = '';
        list.style.display = 'none';
        return;
      }
      list.style.display = 'flex';
      list.innerHTML = _contractScreenshots.map(function(dataUrl, i) {
        return '<div class="contract-screenshot-thumb" data-i="' + i + '">' +
          '<img src="' + dataUrl + '" alt="Скрин ' + (i + 1) + '">' +
          '<button type="button" class="contract-screenshot-rm" onclick="window.__contractRemoveScreenshot&&window.__contractRemoveScreenshot(' + i + ')" title="Удалить">×</button>' +
          '</div>';
      }).join('');
    }

    window.__contractRemoveScreenshot = function(i) {
      _contractScreenshots.splice(i, 1);
      renderContractScreenshots();
      saveContractDraftNow();
    };

    function addContractScreenshot(file) {
      if (!file || !file.type.match(/^image\/(png|jpeg|jpg|webp)$/i)) return;
      var reader = new FileReader();
      reader.onload = function() {
        _contractScreenshots.push(reader.result);
        renderContractScreenshots();
        saveContractDraftNow();
      };
      reader.readAsDataURL(file);
    }

    var fileInp = document.getElementById('contract-file-inp');
    if (manualFioEl) {
      manualFioEl.addEventListener('input', function() {
        if (fioEl) fioEl.value = manualFioEl.value.trim();
        var nameEditor = document.querySelector('#contractParsedRequisites .contract-parsed-input[data-fields="shortName,fio"]');
        if (nameEditor && document.activeElement !== nameEditor) nameEditor.value = manualFioEl.value.trim();
        refreshClientCaption();
        if (!manualFioEl.value.trim()) setSecondaryVisible(false);
      });
    }

    function processRequisitesText(text, sourceLabel) {
      var raw = String(text || '').trim();
      if (!raw) {
        if (typeof window.__showToast === 'function') window.__showToast('Пустой текст в ' + sourceLabel);
        else alert('Пустой текст в ' + sourceLabel);
        return;
      }
      var parsed = parseRequisitesFromText(raw);
      applyParsed(parsed);
      renderParsedRequisites(parsed);
      refreshClientCaption();
      setSecondaryVisible(true);
      if (typeof window.__showToast === 'function') window.__showToast('Реквизиты обработаны из ' + sourceLabel);
      else alert('Реквизиты извлечены и заполнены');
    }
    function handleFile(file) {
      if (!file) return;
      var ext = (file.name || '').toLowerCase();
      var type = String(file.type || '').toLowerCase();
      var isSupported = ext.endsWith('.txt') || ext.endsWith('.doc') || ext.endsWith('.docx') || ext.endsWith('.pdf') || /^image\//.test(type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(ext);
      if (!isSupported) {
        alert('Поддерживаются .txt, .doc, .docx, .pdf и картинки/скриншоты');
        return;
      }
      var statusEl = document.getElementById('contractSaveStatus');
      if (statusEl) statusEl.textContent = /^image\//.test(type) ? 'Распознаю картинку с реквизитами...' : 'Читаю реквизиты из файла...';
      readFileAsText(file, function(err, text) {
        if (err) {
          if (statusEl) statusEl.textContent = '';
          alert(err.message || 'Ошибка чтения файла');
          return;
        }
        if (statusEl) statusEl.textContent = '';
        processRequisitesText(text, 'файла');
      });
    }
    if (fileInp) fileInp.addEventListener('change', function() {
      var f = fileInp.files && fileInp.files[0];
      handleFile(f);
      fileInp.value = '';
    });
    var requisitesDrop = document.querySelector('.contract-requisites-section');
    var aiLineDrop = document.querySelector('.contract-ai-line');
    [requisitesDrop, aiLineDrop].forEach(function(dropEl) {
      if (!dropEl) return;
      dropEl.addEventListener('dragover', function(e) {
        e.preventDefault();
        dropEl.classList.add('contract-drop-over');
      });
      dropEl.addEventListener('dragleave', function() {
        dropEl.classList.remove('contract-drop-over');
      });
      dropEl.addEventListener('drop', function(e) {
        e.preventDefault();
        dropEl.classList.remove('contract-drop-over');
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        handleFile(f);
      });
    });

    var screenshotsDrop = document.getElementById('contract-screenshots-drop');
    var screenshotsInp = document.getElementById('contract-screenshots-inp');
    if (screenshotsDrop) {
      screenshotsDrop.addEventListener('click', function() { screenshotsInp && screenshotsInp.click(); });
      screenshotsDrop.addEventListener('dragover', function(e) { e.preventDefault(); screenshotsDrop.classList.add('contract-drop-over'); });
      screenshotsDrop.addEventListener('dragleave', function() { screenshotsDrop.classList.remove('contract-drop-over'); });
      screenshotsDrop.addEventListener('drop', function(e) {
        e.preventDefault();
        screenshotsDrop.classList.remove('contract-drop-over');
        var files = e.dataTransfer && e.dataTransfer.files;
        if (files) for (var i = 0; i < files.length; i++) addContractScreenshot(files[i]);
      });
    }
    if (screenshotsInp) {
      screenshotsInp.addEventListener('change', function() {
        var files = screenshotsInp.files;
        if (files) for (var i = 0; i < files.length; i++) addContractScreenshot(files[i]);
        screenshotsInp.value = '';
      });
    }

    var livePreviewTimer = null;
    function scheduleLivePreview() {
      clearTimeout(livePreviewTimer);
      livePreviewTimer = setTimeout(function() {
        if (!container.isConnected) return;
        if (typeof window.__contractGenerate === 'function') window.__contractGenerate();
      }, 180);
    }
    container.addEventListener('input', scheduleLivePreview);
    container.addEventListener('change', scheduleLivePreview);
    container.addEventListener('input', scheduleContractDraftSave);
    container.addEventListener('change', scheduleContractDraftSave);

    return { getFormData: getFormData, setFormData: setFormData };
  }

  function renderContractPreview(container, docs) {
    docs = docs || {};
    var pages = [];
    if (docs.contract) pages.push('<div class="contract-preview-page-label">Договор</div><div class="contract-preview-page"><div class="contract-preview-inner">' + docs.contract + '</div></div>');
    if (docs.appendix) pages.push('<div class="contract-preview-page-label">Приложение</div><div class="contract-preview-page"><div class="contract-preview-inner">' + docs.appendix + '</div></div>');
    if (!pages.length) pages.push('<div class="contract-preview-placeholder" style="padding:40px;text-align:center;color:var(--muted);font-size:13px">Заполните реквизиты и параметры, затем нажмите «Сгенерировать договор»</div>');
    container.innerHTML = '<div class="contract-preview-wrap">' + pages.join('') + '</div>';
  }

  function renderContractGenerator(mainContentEl) {
    var lastGeneratedHtml = '';
    var lastGeneratedDocs = null;
    var lastGeneratedData = null;
    var lastDrivePdfDoc = null;

    function folderIdFromLink(link) {
      var m = String(link || '').match(/\/folders\/([a-zA-Z0-9_-]+)/);
      return m ? m[1] : '';
    }
    function getTargetFolderCtx() {
      if (window.ContractClientSync && typeof window.ContractClientSync.target === 'function') {
        var target = window.ContractClientSync.target();
        if (target) return { folderId: String(target.folderId || target.folder_id || target.drive_folder_id || folderIdFromLink(target.folderLink) || '').trim(), name: target.company || target.title || target.projectTitle || 'Клиент', source: 'bound' };
      }
      var selected = (typeof getSelectedAnalyticsRecentProject === 'function') ? getSelectedAnalyticsRecentProject() : null;
      if (selected) {
        var selectedFid = String(selected.folderId || folderIdFromLink(selected.folderLink) || '').trim();
        return {
          folderId: selectedFid,
          name: selected.company || selected.title || selected.projectTitle || 'Клиент',
          source: 'selected'
        };
      }
      var ac = null;
      if (typeof getActiveClient === 'function') ac = getActiveClient();
      if (!ac && typeof window.__goalsGetActiveClient === 'function') ac = window.__goalsGetActiveClient();
      if (ac) {
        var fid = String(ac.folderId || folderIdFromLink(ac.folderLink) || '').trim();
        return { folderId: fid, name: ac.company || ac.contact_name || 'Клиент', source: 'active' };
      }
      return null;
    }
    function updateSaveButtonState() {
      var btn = document.getElementById('contractSaveWBtn');
      var st = document.getElementById('contractSaveStatus');
      var pdfDownloadBtn = document.getElementById('contractDownloadPdfBtn');
      if (!btn) return;
      var ctx = getTargetFolderCtx();
      if (pdfDownloadBtn && !lastDrivePdfDoc) pdfDownloadBtn.style.display = 'none';
      if (!ctx || !ctx.folderId) {
        btn.style.display = 'inline-flex';
        btn.disabled = false;
        btn.title = 'Скачать .doc (локально)';
        if (st) st.textContent = '';
        return;
      }
      btn.style.display = 'inline-flex';
      btn.disabled = false;
      btn.title = 'Сохранить договор в Google Docs';
      if (st && !st.textContent) st.textContent = 'Папка: ' + String(ctx.name || 'Клиент');
    }
    function triggerBlobDownload(blob, filename) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = String(filename || 'document.pdf');
      document.body.appendChild(a);
      a.click();
      setTimeout(function() {
        try { URL.revokeObjectURL(a.href); } catch (e) {}
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 60000);
    }
    function setPdfDownloadReady(docMeta) {
      lastDrivePdfDoc = docMeta || null;
      var btn = document.getElementById('contractDownloadPdfBtn');
      if (!btn) return;
      btn.style.display = lastDrivePdfDoc ? 'inline-flex' : 'none';
      btn.disabled = false;
      if (lastDrivePdfDoc && lastDrivePdfDoc.downloadUrl) {
        btn.title = 'Скачать PDF из Google Docs';
      } else {
        btn.title = '';
      }
    }
    function wrapContractHtml(innerHtml) {
      return '<!doctype html><html><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;background:#fff;color:#111;font-family:Golos Text,Arial,sans-serif">' +
        String(innerHtml || '') +
        '</body></html>';
    }
    function splitBase64Lines(s, lineLen) {
      var src = String(s || '');
      var out = [];
      var n = Math.max(32, lineLen || 76);
      for (var i = 0; i < src.length; i += n) out.push(src.slice(i, i + n));
      return out.join('\r\n');
    }
    function toBase64Utf8(s) {
      try {
        return btoa(unescape(encodeURIComponent(String(s || ''))));
      } catch (e) {
        return btoa(String(s || ''));
      }
    }
    function buildWordMhtml(htmlStr) {
      var boundary = '----=_NextPart_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
      var imageParts = [];
      var idx = 0;
      var html = String(htmlStr || '').replace(/(<img\b[^>]*\bsrc=["'])(data:image\/[^"']+)(["'][^>]*>)/gi, function(full, a, src, c) {
        var m = String(src || '').match(/^data:([^;]+);base64,(.+)$/i);
        if (!m) return full;
        var mime = String(m[1] || 'image/png').toLowerCase();
        var ext = (mime.split('/')[1] || 'png').replace(/[^\w]/g, '') || 'png';
        var contentLocation = 'file:///C:/contract/image_' + (++idx) + '.' + ext;
        imageParts.push({
          mime: mime,
          base64: m[2],
          location: contentLocation
        });
        return a + contentLocation + c;
      });
      var htmlDoc = wrapContractHtml(html);
      var lines = [
        'MIME-Version: 1.0',
        'Content-Type: multipart/related; boundary="' + boundary + '"; type="text/html"',
        '',
        '--' + boundary,
        'Content-Type: text/html; charset="utf-8"',
        'Content-Transfer-Encoding: base64',
        'Content-Location: file:///C:/contract/document.html',
        '',
        splitBase64Lines(toBase64Utf8(htmlDoc), 76),
        ''
      ];
      imageParts.forEach(function(p) {
        lines.push('--' + boundary);
        lines.push('Content-Type: ' + p.mime);
        lines.push('Content-Transfer-Encoding: base64');
        lines.push('Content-Location: ' + p.location);
        lines.push('');
        lines.push(splitBase64Lines(p.base64, 76));
        lines.push('');
      });
      lines.push('--' + boundary + '--');
      return lines.join('\r\n');
    }
    function waitForImagesLoaded(rootEl) {
      var imgs = Array.prototype.slice.call((rootEl || document).querySelectorAll('img'));
      if (!imgs.length) return Promise.resolve();
      return Promise.all(imgs.map(function(img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function(resolve) {
          img.onload = function() { resolve(); };
          img.onerror = function() { resolve(); };
        });
      }));
    }
    function blobToDataUrl(blob) {
      return new Promise(function(resolve, reject) {
        try {
          var r = new FileReader();
          r.onload = function() { resolve(String(r.result || '')); };
          r.onerror = function() { reject(new Error('Не удалось прочитать изображение')); };
          r.readAsDataURL(blob);
        } catch (e) {
          reject(e);
        }
      });
    }
    async function inlineExportImages(htmlStr) {
      var html = String(htmlStr || '');
      var srcMap = {};
      var jobs = [];
      var imgRx = /(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi;
      html.replace(imgRx, function(_, _a, src) {
        var key = String(src || '').trim();
        if (!key || /^data:|^blob:/i.test(key) || srcMap[key]) return _;
        jobs.push((async function() {
          try {
            var abs = new URL(key, window.location.href).href;
            var resp = await fetch(abs, { cache: 'no-store' });
            if (!resp || !resp.ok) return;
            var blob = await resp.blob();
            srcMap[key] = await blobToDataUrl(blob);
          } catch (e) {}
        })());
        return _;
      });
      if (jobs.length) await Promise.all(jobs);
      if (!Object.keys(srcMap).length) return html;
      return html.replace(imgRx, function(full, a, src, c) {
        var key = String(src || '').trim();
        return srcMap[key] ? (a + srcMap[key] + c) : full;
      });
    }

    function contractPdfRenderScale(width, height) {
      var w = Math.max(1, Number(width) || 794);
      var h = Math.max(1, Number(height) || 1123);
      return Math.min(2, Math.sqrt(4000000 / (w * h)), 16384 / w, 16384 / h);
    }

    function htmlToPdfBlob(htmlStr, fileName) {
      return new Promise(function(resolve, reject) {
        getPdfRenderDeps(function(err, html2canvasFn, jsPdfCtor) {
          if (err || typeof html2canvasFn !== 'function' || typeof jsPdfCtor !== 'function') {
            reject(err || new Error('Модуль PDF недоступен'));
            return;
          }
          var host = document.createElement('div');
          var renderedCanvas = null;
          function cleanup() {
            if (host.parentNode) host.parentNode.removeChild(host);
            if (renderedCanvas) {
              renderedCanvas.width = 0;
              renderedCanvas.height = 0;
              renderedCanvas = null;
            }
          }
          host.className = 'contract-pdf-export-host';
          host.style.position = 'fixed';
          host.style.left = '0';
          host.style.top = '0';
          host.style.width = '210mm';
          host.style.minWidth = '210mm';
          host.style.maxWidth = '210mm';
          host.style.background = '#fff';
          host.style.overflow = 'visible';
          host.style.transform = 'none';
          host.style.zoom = '1';
          host.style.pointerEvents = 'none';
          host.style.zIndex = '-1';
          host.innerHTML =
            '<style>' +
            '.contract-pdf-export-host,.contract-pdf-export-host *{-webkit-text-size-adjust:100%!important;text-size-adjust:100%!important}' +
            '.contract-pdf-export-host{contain:layout style!important}' +
            '.contract-pdf-export-host .contract-document{width:210mm!important;min-width:210mm!important;max-width:210mm!important;min-height:297mm!important;margin:0!important;box-sizing:border-box!important;transform:none!important;zoom:1!important;background:#fff!important;overflow:visible!important}' +
            '.contract-pdf-export-host .contract-doc-body{min-width:0!important}' +
            '.contract-pdf-export-host .contract-doc-header img,.contract-pdf-export-host .contract-doc-footer img{max-width:100%!important}' +
            '.contract-pdf-export-host table{break-inside:avoid!important;page-break-inside:avoid!important}' +
            '</style>' +
            String(htmlStr || '');
          document.body.appendChild(host);
          var source = host.querySelector('.contract-document') || host;
          source.style.width = '210mm';
          source.style.minWidth = '210mm';
          source.style.maxWidth = 'none';
          source.style.minHeight = '297mm';
          source.style.boxSizing = 'border-box';
          waitForImagesLoaded(host).then(function() {
            var rect = source.getBoundingClientRect();
            var sourceWidth = Math.ceil(rect.width || 794);
            var sourceHeight = Math.ceil(source.scrollHeight || rect.height || 1123);
            html2canvasFn(source, {
              scale: contractPdfRenderScale(sourceWidth, sourceHeight),
              useCORS: true,
              backgroundColor: '#ffffff',
              width: sourceWidth,
              height: sourceHeight,
              windowWidth: sourceWidth,
              windowHeight: sourceHeight,
              scrollX: 0,
              scrollY: 0,
              x: 0,
              y: 0
            }).then(function(canvas) {
              renderedCanvas = canvas;
              if (!canvas.width || !canvas.height) throw new Error('Не удалось отрисовать PDF. Повторите после закрытия других вкладок.');
              var pdf = new jsPdfCtor({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
              var pageWmm = 210;
              var pageHmm = 297;
              var pageHpx = Math.floor(canvas.width * pageHmm / pageWmm);
              var y = 0;
              var page = 0;
              while (y < canvas.height) {
                var sliceH = Math.min(pageHpx, canvas.height - y);
                var pageCanvas = document.createElement('canvas');
                pageCanvas.width = canvas.width;
                pageCanvas.height = sliceH;
                var ctx = pageCanvas.getContext('2d');
                if (!ctx) {
                  pageCanvas.width = 0;
                  pageCanvas.height = 0;
                  throw new Error('Недостаточно памяти для создания PDF. Повторите после закрытия других вкладок.');
                }
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
                ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
                if (page > 0) pdf.addPage();
                try {
                  var pageImage = pageCanvas.toDataURL('image/jpeg', 0.98);
                  if (!/^data:image\//.test(pageImage)) throw new Error('Недостаточно памяти для создания PDF.');
                  pdf.addImage(pageImage, 'JPEG', 0, 0, pageWmm, sliceH * pageWmm / canvas.width);
                } finally {
                  pageCanvas.width = 0;
                  pageCanvas.height = 0;
                }
                y += sliceH;
                page++;
              }
              var pdfBlob = pdf.output('blob');
              cleanup();
              resolve(pdfBlob);
            }).catch(function(error) {
              cleanup();
              reject(error);
            });
          }).catch(function(error) {
            cleanup();
            reject(error);
          });
        });
      });
    }

    var wrap = document.createElement('div');
    wrap.className = 'contract-generator';
    wrap.innerHTML = '<div class="contract-generator-preview" id="contractPreviewArea"></div><div class="contract-generator-form" id="contractFormArea"></div>';
    mainContentEl.innerHTML = '';
    mainContentEl.appendChild(wrap);
    mainContentEl.scrollTop = 0;
    var wrapEl = mainContentEl.closest('.content-wrap');
    if (wrapEl) wrapEl.scrollTop = 0;

    var formArea = document.getElementById('contractFormArea');
    var previewArea = document.getElementById('contractPreviewArea');
    if (previewArea) renderContractPreview(previewArea, null);
    var CONTRACT_PREVIEW_SCALE_KEY = 'avitolog_contract_preview_scale_v2';
    var contractPreviewScale = 1;
    try {
      contractPreviewScale = Math.max(0.75, Math.min(1.35, parseFloat(localStorage.getItem(CONTRACT_PREVIEW_SCALE_KEY) || '1') || 1));
    } catch (e) {}
    var contractTouchLensEnabled = false;
    var contractTouchLensEl = null;

    function applyContractPreviewScale() {
      var wrapPreview = previewArea && previewArea.querySelector('.contract-preview-wrap');
      var label = document.getElementById('contractPreviewZoomLabel');
      if (label) label.textContent = Math.round(contractPreviewScale * 100) + '%';
      if (!wrapPreview) return;
      var page = wrapPreview.querySelector('.contract-preview-page');
      wrapPreview.style.zoom = '1';
      wrapPreview.style.transform = 'none';
      var pageWidth = page ? page.offsetWidth : 0;
      var availableWidth = previewArea ? Math.max(240, previewArea.clientWidth - 8) : pageWidth;
      var fitScale = pageWidth > 0 ? Math.min(1, availableWidth / (pageWidth + 36)) : 1;
      var effectiveScale = Math.max(0.52, Math.min(1.35, fitScale * contractPreviewScale));
      wrapPreview.style.zoom = String(effectiveScale);
      wrapPreview.style.transformOrigin = 'top center';
      wrapPreview.classList.toggle('contract-preview-zoomed', effectiveScale !== 1);
      if (previewArea) previewArea.scrollLeft = 0;
    }

    window.__contractPreviewZoom = function(delta, reset) {
      contractPreviewScale = reset ? 1 : Math.max(0.75, Math.min(1.35, Math.round((contractPreviewScale + Number(delta || 0)) * 100) / 100));
      try { localStorage.setItem(CONTRACT_PREVIEW_SCALE_KEY, String(contractPreviewScale)); } catch (e) {}
      applyContractPreviewScale();
    };
    window.__contractApplyPreviewScale = applyContractPreviewScale;

    function ensureContractTouchLens() {
      if (contractTouchLensEl) return contractTouchLensEl;
      contractTouchLensEl = document.createElement('div');
      contractTouchLensEl.className = 'contract-touch-lens';
      contractTouchLensEl.innerHTML = '<div class="contract-touch-lens-cross">+</div><div class="contract-touch-lens-text">Точное касание</div>';
      document.body.appendChild(contractTouchLensEl);
      return contractTouchLensEl;
    }
    function describeContractTouchTarget(el) {
      if (!el) return 'Пустая зона';
      var hit = el.closest && el.closest('button,input,select,textarea,label,.contract-appendix-item,.contract-gender-switch');
      if (!hit) return 'Прокрутка / предпросмотр';
      if (hit.tagName === 'INPUT' || hit.tagName === 'TEXTAREA') return hit.value || hit.placeholder || 'Поле ввода';
      if (hit.tagName === 'SELECT') return (hit.options && hit.options[hit.selectedIndex] ? hit.options[hit.selectedIndex].text : '') || 'Список';
      return String(hit.textContent || hit.getAttribute('title') || 'Кнопка').replace(/\s+/g, ' ').trim().slice(0, 70);
    }
    function moveContractTouchLens(ev) {
      if (!contractTouchLensEnabled || !ev) return;
      var lens = ensureContractTouchLens();
      var x = ev.clientX || 0;
      var y = ev.clientY || 0;
      lens.style.left = Math.max(10, Math.min(window.innerWidth - 156, x - 74)) + 'px';
      lens.style.top = Math.max(10, y - 134) + 'px';
      var label = lens.querySelector('.contract-touch-lens-text');
      if (label) label.textContent = describeContractTouchTarget(document.elementFromPoint(x, y));
      lens.classList.add('on');
    }
    function hideContractTouchLensSoon() {
      if (!contractTouchLensEl) return;
      setTimeout(function() {
        if (contractTouchLensEl) contractTouchLensEl.classList.remove('on');
      }, 420);
    }
    window.__contractToggleTouchLens = function() {
      contractTouchLensEnabled = !contractTouchLensEnabled;
      var btn = document.getElementById('contractTouchLensBtn');
      if (btn) btn.classList.toggle('on', contractTouchLensEnabled);
      if (!contractTouchLensEnabled && contractTouchLensEl) contractTouchLensEl.classList.remove('on');
    };
    if (wrap && !wrap.__contractTouchLensBound) {
      wrap.__contractTouchLensBound = true;
      wrap.addEventListener('pointerdown', function(ev) {
        if (!contractTouchLensEnabled) return;
        if (ev.target && ev.target.closest && ev.target.closest('.contract-mobile-tools')) return;
        moveContractTouchLens(ev);
      }, { passive: true });
      wrap.addEventListener('pointermove', function(ev) {
        if (!contractTouchLensEnabled) return;
        moveContractTouchLens(ev);
      }, { passive: true });
      wrap.addEventListener('pointerup', hideContractTouchLensSoon, { passive: true });
      wrap.addEventListener('pointercancel', hideContractTouchLensSoon, { passive: true });
    }
    if (!window.__contractPreviewResizeBound) {
      window.__contractPreviewResizeBound = true;
      window.addEventListener('resize', function() {
        if (typeof window.__contractPreviewResizeTimer !== 'undefined') clearTimeout(window.__contractPreviewResizeTimer);
        window.__contractPreviewResizeTimer = setTimeout(function() {
          try { if (typeof window.__contractApplyPreviewScale === 'function') window.__contractApplyPreviewScale(); } catch (e) {}
        }, 80);
      }, { passive: true });
      window.addEventListener('orientationchange', function() {
        setTimeout(function() {
          try { if (typeof window.__contractApplyPreviewScale === 'function') window.__contractApplyPreviewScale(); } catch (e) {}
        }, 220);
      }, { passive: true });
    }
    applyContractPreviewScale();

    renderContractForm(formArea, function(data) {
      var docs = generateContractDocuments(data);
      lastGeneratedDocs = docs;
      lastGeneratedHtml = docs.contract + (docs.appendix || '');
      lastGeneratedData = data || null;
      setPdfDownloadReady(null);
      renderContractPreview(previewArea, docs);
      applyContractPreviewScale();
      updateSaveButtonState();
    }, function() {
      lastGeneratedHtml = '';
      lastGeneratedDocs = null;
      lastGeneratedData = null;
      setPdfDownloadReady(null);
      if (previewArea) {
        renderContractPreview(previewArea, null);
        applyContractPreviewScale();
      }
      updateSaveButtonState();
    });

    var rememberClientDataForExport = window.__contractRememberClientData;
    var rememberServiceTermForExport = window.__contractRememberServiceTerm;
    if (typeof window.__contractGenerate === 'function') window.__contractGenerate();

    window.__contractDownloadLocal = async function() {
      var st = document.getElementById('contractSaveStatus');
      var btn = document.getElementById('contractDownloadLocalBtn');
      if (typeof window.__contractGenerate === 'function') window.__contractGenerate();
      if (!lastGeneratedHtml) {
        if (st) st.textContent = 'Сначала сгенерируйте договор';
        return;
      }
      var oldText = btn ? btn.textContent : '';
      var exportData = lastGeneratedData, exportHtml = lastGeneratedHtml, exportDocs = lastGeneratedDocs;
      try {
        if (btn) { btn.disabled = true; btn.textContent = 'Готовлю файл...'; }
        var who = (exportData && (exportData.fio || exportData.companyName)) || 'Клиент';
        var safeWho = String(who).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Клиент';
        var hasAppendix = !!(exportDocs && exportDocs.appendix);
        var fileName = (hasAppendix ? 'Договор и приложение - ' : 'Договор - ') + safeWho + '.doc';
        var htmlForExport = await inlineExportImages(exportHtml);
        var mhtml = buildWordMhtml(htmlForExport);
        triggerBlobDownload(new Blob([mhtml], { type: 'application/msword;charset=utf-8' }), fileName);
        if (typeof rememberServiceTermForExport === 'function') await rememberServiceTermForExport(exportData);
        if (typeof rememberClientDataForExport === 'function') await rememberClientDataForExport(exportData);
        if (st) st.textContent = '✓ Скачан файл: ' + fileName;
      } catch (error) {
        if (st) st.textContent = 'Ошибка скачивания: ' + String((error && error.message) || error);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = oldText || '⬇ Скачать договор + приложение'; }
      }
    };

    window.__contractSaveW = async function() {
      var st = document.getElementById('contractSaveStatus');
      var btn = document.getElementById('contractSaveWBtn');
      var ctx = getTargetFolderCtx();
      if (typeof window.__contractGenerate === 'function') window.__contractGenerate();
      if (!lastGeneratedHtml) {
        if (st) st.textContent = 'Сначала сгенерируйте договор';
        return;
      }
      function downloadDocLocal(name, htmlStr) {
        var mhtml = buildWordMhtml(htmlStr);
        var blob = new Blob([mhtml], { type: 'application/msword;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (name || 'Договор') + '.doc';
        document.body.appendChild(a);
        a.click();
        setTimeout(function() {
          URL.revokeObjectURL(a.href);
          if (a.parentNode) a.parentNode.removeChild(a);
        }, 60000);
      }
      var exportData = lastGeneratedData, exportHtml = lastGeneratedHtml;
      try {
        if (btn) btn.disabled = true;
        var who = (exportData && (exportData.fio || exportData.companyName)) || (ctx && ctx.name) || 'Клиент';
        if (typeof window.resolveWritableDriveFolder === 'function') {
          var resolvedFolderId = await window.resolveWritableDriveFolder(ctx && ctx.folderId, who);
          if (resolvedFolderId) ctx = { folderId: resolvedFolderId, name: who, source: (ctx && ctx.source) || 'personal' };
        }
        var docName = '📜 Договор — ' + String(who);
        var htmlForExport = await inlineExportImages(exportHtml);
        var canDrive = !!(ctx && ctx.folderId && typeof driveCreateGoogleDoc === 'function' && typeof getDriveToken === 'function');
        if (canDrive) {
          if (st) st.textContent = 'Сохраняю в Google Docs...';
          await getDriveToken();
          var res = await driveCreateGoogleDoc(docName, wrapContractHtml(htmlForExport), ctx.folderId);
          if (typeof rememberServiceTermForExport === 'function') await rememberServiceTermForExport(exportData);
          if (typeof rememberClientDataForExport === 'function') await rememberClientDataForExport(exportData);
          if (st) {
            var link = res && res.webViewLink ? String(res.webViewLink) : '';
            st.innerHTML = link
              ? '✓ Сохранено в Drive · <a href="' + link + '" target="_blank" rel="noopener" style="color:#7cf5ff;text-decoration:underline">Открыть</a>'
              : '✓ Сохранено в папку';
          }
        } else {
          downloadDocLocal(docName, htmlForExport);
          if (typeof rememberServiceTermForExport === 'function') await rememberServiceTermForExport(exportData);
          if (typeof rememberClientDataForExport === 'function') await rememberClientDataForExport(exportData);
          if (st) st.textContent = '✓ Скачан .doc файл';
        }
      } catch (e) {
        try {
          var who2 = (exportData && (exportData.fio || exportData.companyName)) || 'Клиент';
          var htmlForExportFallback = await inlineExportImages(exportHtml);
          downloadDocLocal('📜 Договор — ' + String(who2), htmlForExportFallback);
          if (typeof rememberServiceTermForExport === 'function') await rememberServiceTermForExport(exportData);
          if (typeof rememberClientDataForExport === 'function') await rememberClientDataForExport(exportData);
          if (st) st.textContent = 'Drive недоступен, скачан .doc файл';
        } catch (e2) {
          if (st) st.textContent = 'Ошибка сохранения: ' + String((e2 && e2.message) || e2 || e);
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    };

    window.__contractSavePdf = async function() {
      var st = document.getElementById('contractSaveStatus');
      var btn = document.getElementById('contractSavePdfBtn');
      setPdfDownloadReady(null);
      if (typeof window.__contractGenerate === 'function') window.__contractGenerate();
      if (!lastGeneratedHtml) {
        if (st) st.textContent = 'Сначала сгенерируйте договор';
        return;
      }
      var ctx = getTargetFolderCtx();
      var exportData = lastGeneratedData, exportHtml = lastGeneratedHtml, exportDocs = lastGeneratedDocs;
      var canDrive = !!(typeof driveUploadBlob === 'function' && typeof getDriveToken === 'function');
      if (!canDrive) {
        if (st) st.textContent = 'Подключите Google Drive и повторите.';
        return;
      }
      try {
        if (btn) btn.disabled = true;
        if (st) st.textContent = 'Сохраняю в Google Drive...';
        var who = (exportData && (exportData.fio || exportData.companyName)) || (ctx && ctx.name) || 'Клиент';
        if (typeof window.resolveWritableDriveFolder === 'function') {
          var resolvedPdfFolderId = await window.resolveWritableDriveFolder(ctx && ctx.folderId, who);
          if (resolvedPdfFolderId) ctx = { folderId: resolvedPdfFolderId, name: who, source: (ctx && ctx.source) || 'personal' };
        }
        canDrive = !!(ctx && ctx.folderId && typeof driveUploadBlob === 'function' && typeof getDriveToken === 'function');
        if (!canDrive) throw new Error('Не удалось выбрать доступную папку Google Drive.');
        await getDriveToken();
        var safeWho = String(who).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Клиент';
        var contractName = 'Договор - ' + safeWho + '.pdf';
        var appendixName = 'Приложение - ' + safeWho + '.pdf';
        var contractHtml = await inlineExportImages(exportDocs && exportDocs.contract ? exportDocs.contract : exportHtml);
        var contractBlob = await htmlToPdfBlob(contractHtml, contractName);
        var contractResult = await driveUploadBlob(contractName, contractBlob, 'application/pdf', ctx.folderId);
        if (typeof rememberServiceTermForExport === 'function') await rememberServiceTermForExport(exportData);
        if (typeof rememberClientDataForExport === 'function') await rememberClientDataForExport(exportData);
        var appendixResult = null;
        var appendixBlob = null;
        if (exportDocs && exportDocs.appendix) {
          var appendixHtml = await inlineExportImages(exportDocs.appendix);
          appendixBlob = await htmlToPdfBlob(appendixHtml, appendixName);
          appendixResult = await driveUploadBlob(appendixName, appendixBlob, 'application/pdf', ctx.folderId);
        }
        setPdfDownloadReady(null);
        if (st) {
          var contractLink = contractResult && contractResult.webViewLink ? String(contractResult.webViewLink) : '';
          var appendixLink = appendixResult && appendixResult.webViewLink ? String(appendixResult.webViewLink) : '';
          st.innerHTML = '✓ PDF сохранены в папку клиента' +
            (contractLink ? ' · <a href="' + contractLink + '" target="_blank" rel="noopener" style="color:#7cf5ff;text-decoration:underline">Договор</a>' : '') +
            (appendixLink ? ' · <a href="' + appendixLink + '" target="_blank" rel="noopener" style="color:#7cf5ff;text-decoration:underline">Приложение</a>' : '');
          if (contractResult && appendixResult && contractBlob && appendixBlob) {
            var downloadBoth = document.createElement('button');
            downloadBoth.type = 'button';
            downloadBoth.className = 'contract-toolbar-btn contract-btn-savew';
            downloadBoth.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-left:7px;padding:2px 6px;min-width:0;width:auto;line-height:1.15;border-radius:5px;font-size:10px;white-space:nowrap';
            downloadBoth.textContent = '⬇ Скачать';
            downloadBoth.title = 'Скачать сохранённые договор и приложение (2 PDF)';
            downloadBoth.setAttribute('aria-label', 'Скачать договор и приложение в PDF');
            downloadBoth.addEventListener('click', function() {
              triggerBlobDownload(contractBlob, contractName);
              triggerBlobDownload(appendixBlob, appendixName);
            });
            st.appendChild(downloadBoth);
          }
        }
      } catch (e) {
        setPdfDownloadReady(null);
        if (st) st.textContent = 'Ошибка сохранения в Drive: ' + String((e && e.message) || e);
      } finally {
        if (btn) btn.disabled = false;
      }
    };
    window.__contractDownloadPdf = async function() {
      var st = document.getElementById('contractSaveStatus');
      var btn = document.getElementById('contractDownloadPdfBtn');
      if (!lastDrivePdfDoc || !lastDrivePdfDoc.id) {
        if (st) st.textContent = 'Сначала сохраните PDF в Drive.';
        return;
      }
      try {
        if (btn) btn.disabled = true;
        if (st) st.textContent = 'Открываю скачивание PDF...';
        var directUrl = String(lastDrivePdfDoc.downloadUrl || '');
        if (directUrl) {
          window.open(directUrl, '_blank', 'noopener');
          if (st) st.textContent = '✓ Скачивание PDF запущено';
          return;
        }
        var token = await getDriveToken();
        var exportUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(lastDrivePdfDoc.id) + '/export?mimeType=application/pdf';
        var resp = await fetch(exportUrl, { headers: { Authorization: 'Bearer ' + token } });
        if (!resp.ok) throw new Error('Drive export HTTP ' + resp.status);
        triggerBlobDownload(await resp.blob(), (lastDrivePdfDoc.name || 'Договор') + '.pdf');
        if (st) st.textContent = '✓ PDF скачан';
      } catch (e) {
        if (st) st.textContent = 'Ошибка скачивания PDF: ' + String((e && e.message) || e);
      } finally {
        if (btn) btn.disabled = false;
      }
    };

    window.__contractRefreshSaveButton = updateSaveButtonState;
    updateSaveButtonState();
  }

  window.ContractGenerator = {
    render: renderContractGenerator,
    generateContract: generateContract,
    parseRequisitesFromText: parseRequisitesFromText
  };
  window.__showContractGenerator = renderContractGenerator;
})();
