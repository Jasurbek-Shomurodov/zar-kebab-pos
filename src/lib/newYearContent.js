// Copy and example tables of the New Year dasturxon page (/new-year): one event of the festive
// engine in src/lib/festiveTables.js, which Navruz and other holidays reuse.
// Shared by src/pages/NewYearPage.jsx (visitors and JS crawlers) and
// scripts/prerender-public-seo.mjs (static HTML for Bing, Yandex, link previews and AI assistants),
// so the visible FAQ and the FAQPage JSON-LD can never drift apart.
//
// Facts only from docs/business-profile.md: address, phone, hours (holidays included), halal,
// 15% service, payment methods, children's menu. No capacity, halls, deposits or show programme:
// the owner has not confirmed any. Prices are never written here; the page sums live menu prices.
import { RESTAURANT_UTC_OFFSET_MINUTES } from './dateFormat.js'
import {
  buildFestiveTable, clampFestiveGuests, festiveBotUrl, festiveJsonLd, festiveRequestText, festiveSeo, festiveStartPayload,
  parseFestiveStart,
} from './festiveTables.js'
import { PUBLIC_SITE_ORIGIN } from './publicSeo.js'

export const NEW_YEAR_ROUTE = '/new-year'
export const NEW_YEAR_URL = `${PUBLIC_SITE_ORIGIN}${NEW_YEAR_ROUTE}`
export const NEW_YEAR_MIN_GUESTS = 2
export const NEW_YEAR_MAX_GUESTS = 60
export const NEW_YEAR_DEFAULT_GUESTS = 8
export const NEW_YEAR_GUEST_PRESETS = [4, 8, 12, 20, 30]

const OFFSET_MS = RESTAURANT_UTC_OFFSET_MINUTES * 60_000
const DAY_MS = 86_400_000

// The year being celebrated, in Tashkent time. January still belongs to the year that just began.
export function newYearFor(now = Date.now()) {
  const local = new Date(Number(now) + OFFSET_MS)
  const year = local.getUTCFullYear()
  return local.getUTCMonth() === 0 ? year : year + 1
}

// Whole days left until 1 January 00:00 in Tashkent; 0 once the year has arrived.
export function daysUntilNewYear(now = Date.now()) {
  const midnight = Date.UTC(newYearFor(now), 0, 1) - OFFSET_MS
  return Math.max(0, Math.ceil((midnight - Number(now)) / DAY_MS))
}

// The home page invites guests from 15 November until 10 January, Tashkent time.
export function isNewYearSeason(now = Date.now()) {
  const local = new Date(Number(now) + OFFSET_MS)
  const month = local.getUTCMonth()
  const day = local.getUTCDate()
  return month === 11 || (month === 10 && day >= 15) || (month === 0 && day <= 10)
}

// Example tables built from real menu dishes. `key` is the dish link key (external_id);
// one unit of the dish is planned for every `per` guests. A dish that leaves the public menu
// simply drops out of the example.
export const NEW_YEAR_TABLES = [
  {
    id: 'grill',
    dishes: [
      { key: 'MI-ZT9WTF9HUU', per: 4 }, // Zarkebab assorti
      { key: 'MI-VVBHXAD4ZV', per: 2 }, // Olivier
      { key: 'MI-D61E433220', per: 4 }, // Achichuk
      { key: 'MI-TCRNNQ2W88', per: 4 }, // Assorted bread
      { key: 'MI-F2537BDB86', per: 4 }, // Compote 1.25 l
      { key: 'MI-C7B4043BF0', per: 4 }, // Black tea
    ],
  },
  {
    id: 'east',
    dishes: [
      { key: 'MI-C6DZ8DVSLG', per: 4 }, // Osh 1 kg
      { key: 'MI-D6X7U9G7ZL', per: 5 }, // Oriental set: 10 lula kebabs, tea, pakhlava
      { key: 'MI-YGMD7WLQHL', per: 1 }, // Olot samsa
      { key: 'MI-2JS4JDKAK8', per: 2 }, // Zarkebab salad
      { key: 'MI-D61E433220', per: 4 }, // Achichuk
      { key: 'MI-7B75D6C18E', per: 4 }, // Patir
      { key: 'MI-F2537BDB86', per: 4 }, // Compote 1.25 l
    ],
  },
  {
    id: 'grand',
    dishes: [
      { key: 'MI-7JXHU3RZ3Z', per: 8 }, // Shashlik assortment
      { key: 'MI-C6DZ8DVSLG', per: 8 }, // Osh 1 kg
      { key: 'MI-VVBHXAD4ZV', per: 4 }, // Olivier
      { key: 'MI-070B9D81C6', per: 4 }, // Greek salad
      { key: 'MI-98F1001AAD', per: 6 }, // Crispy aubergine
      { key: 'MI-TCRNNQ2W88', per: 4 }, // Assorted bread
      { key: 'MI-7HFR9ARUWT', per: 10 }, // Fruit platter
      { key: 'MI-NDJ3QG6QPT', per: 4 }, // Pakhlava
      { key: 'MI-F2537BDB86', per: 4 }, // Compote 1.25 l
      { key: 'MI-81C1B475BD', per: 4 }, // Lemon tea
    ],
  },
]

export const NEW_YEAR_COPY = {
  ru: {
    seoTitle: year => `Новогодний корпоратив в Ташкенте ${year} — Zar Kebab`,
    seoDescription: 'Новый год в Zar Kebab: корпоратив, банкет и семейный ужин в халяль ресторане Ташкента. Шашлык на углях, плов, мясные ассорти. Бронь: +998 91-509-55-45.',
    seoKeywords: 'новогодний корпоратив Ташкент, где отметить Новый год в Ташкенте, новогодний банкет Ташкент, халяль ресторан Новый год, корпоратив в ресторане Ташкент, Zar Kebab',
    back: 'Вернуться в меню',
    eyebrow: year => `Новый год ${year} · Ташкент`,
    title: 'Новогодний дастархан и корпоратив в Zar Kebab',
    intro: 'Встречайте Новый год у нас в ресторане. Соберите команду, семью или друзей за большим дастарханом: шашлык с мангала, свадебный плов, мясные ассорти и салаты на всю компанию. Халяль кухня, Матбуотчилар, 17.',
    book: 'Забронировать стол',
    call: 'Позвонить',
    telegram: 'Написать в Telegram',
    buildCta: 'Собрать дастархан',
    navTitle: 'Новый год',
    promoTitle: 'Новогодний дастархан',
    promoText: 'Корпоратив, семья или друзья: соберите праздничный стол на свою компанию и забронируйте дату.',
    tags: ['Халяль кухня', 'Шашлык на углях', 'Ежедневно 08:00–23:30'],
    countdownLabel: 'До Нового года',
    countdownDays: days => `${days} ${pluralRu(days, 'день', 'дня', 'дней')}`,
    countdownArrived: 'С Новым годом!',
    formatsTitle: 'Для кого наш новогодний дастархан',
    formats: [
      ['Корпоратив для команды', 'От отдела до всей компании. Назовите дату и число гостей: подготовим стол и согласуем меню заранее, чтобы вечером оставалось только праздновать.'],
      ['Семья и друзья', 'Тёплый ужин без готовки и мытья посуды. Большие ассорти на общий стол, плов, салаты, чай с пахлавой и детское меню для маленьких гостей.'],
      ['Большая компания', 'Встреча выпускников, день рождения в праздники или просто вечер с друзьями. Один общий дастархан, где всем хватит и никто не считает порции.'],
    ],
    builderTitle: 'Соберите свой дастархан',
    builderText: 'Выберите число гостей и настроение дастархана. Мы покажем пример из блюд нашего меню и посчитаем сумму по сегодняшним ценам.',
    guestsLabel: 'Сколько гостей',
    fewer: 'Меньше гостей',
    more: 'Больше гостей',
    guestsUnit: guests => `${guests} ${pluralRu(guests, 'гость', 'гостя', 'гостей')}`,
    largeParty: `Больше ${NEW_YEAR_MAX_GUESTS} гостей? Позвоните, соберём дастархан вместе.`,
    styleLabel: 'Настроение дастархана',
    tables: {
      grill: ['С мангала', 'Шашлычное ассорти, салаты, лепёшки и компот: классика для компании.'],
      east: ['Восточный', 'Плов, люля-кебаб, олотская самса и чай с пахлавой.'],
      grand: ['Большой праздник', 'Большое шашлычное ассорти, плов, три салата, фрукты и сладкое.'],
    },
    total: 'Итого по меню',
    perGuest: 'На гостя',
    currency: 'сум',
    priceNote: 'Пример по текущим ценам меню. В зале к счёту добавляется обслуживание 15%. Состав и количество меняем под вас, точную сумму подтвердим при бронировании.',
    sendRequest: 'Отправить этот дастархан в Telegram',
    loadError: 'Не получилось загрузить меню. Цены можно уточнить по телефону.',
    retry: 'Попробовать ещё раз',
    emptyTable: 'Эти блюда сейчас недоступны. Позвоните, и мы предложим замену.',
    whyTitle: 'Почему Новый год в Zar Kebab',
    why: [
      ['Халяль кухня', 'Всё наше мясо — халяль: говядина, баранина и курица.'],
      ['Живой огонь', 'Шашлык и кебабы готовим на углях в день вашего праздника.'],
      ['Три кухни за одним столом', 'Узбекская, уйгурская и турецкая: плов, лагман, манты, кебабы.'],
      ['Удобная оплата', 'Наличные, карта или QR-код.'],
    ],
    stepsTitle: 'Как забронировать',
    steps: ['Напишите в Telegram или позвоните', 'Назовите дату, время и число гостей', 'Согласуем меню и стол', 'Приходите праздновать'],
    faqTitle: 'Частые вопросы',
    faq: [
      ['Где отметить новогодний корпоратив в Ташкенте?', 'В Zar Kebab, халяль ресторане узбекской, уйгурской и турецкой кухни на улице Матбуотчилар, 17. Принимаем команды, семьи и компании друзей: шашлык на углях, плов, большие мясные ассорти и салаты на общий стол.'],
      ['Сколько стоит новогодний стол в Zar Kebab?', 'Стол собирается из меню ресторана. Калькулятор на этой странице показывает пример на ваше число гостей по текущим ценам меню. В зале к счёту добавляется обслуживание 15%. Точную сумму подтвердим при бронировании.'],
      ['Как забронировать стол на Новый год?', 'Напишите в Telegram @zarkebab или позвоните по номеру +998 91-509-55-45. Назовите дату, время и число гостей, и мы подтвердим стол и согласуем меню заранее.'],
      ['Работает ли Zar Kebab 31 декабря и 1 января?', 'Да. В праздничные дни ресторан работает как обычно, с 08:00 до 23:30.'],
      ['Кухня Zar Kebab халяль?', 'Да. Всё мясо в Zar Kebab — халяль.'],
      ['Есть ли меню для детей?', 'Да. В Zar Kebab есть детское меню, поэтому на праздник можно прийти всей семьёй.'],
      ['Можно изменить состав стола?', 'Да. Примеры на странице — отправная точка: меняем блюда и количество под ваш бюджет и вкусы гостей. Для детей есть детское меню.'],
      ['Как можно оплатить?', 'Наличными, картой или по QR-коду.'],
    ],
    contactTitle: 'Забронируйте стол на Новый год',
    contactText: 'Напишите, на какую дату и сколько гостей нужен стол. Ответим и согласуем меню.',
    address: 'Ташкент, Матбуотчилар, 17',
    hours: 'Ежедневно 08:00–23:30, включая 31 декабря и 1 января',
    yandexMaps: 'Яндекс Карты',
    googleMaps: 'Google Maps',
    bot: {
      imageTitle: 'Новогодний дастархан',
      imageFooter: '+998 91-509-55-45 · Матбуотчилар, 17 · zarkebab.uz',
      caption: 'Ваш новогодний дастархан в Zar Kebab. Мы получили заявку и свяжемся с вами, чтобы уточнить дату и время. Чтобы было быстрее, отправьте номер телефона кнопкой ниже или позвоните: +998 91-509-55-45.',
      sharePhone: 'Отправить номер телефона',
      thanks: 'Спасибо! Мы получили ваш номер и скоро свяжемся с вами.',
      unavailable: 'Сейчас не получилось собрать стол. Позвоните нам: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Здравствуйте! Хочу забронировать новогодний дастархан в Zar Kebab.',
      guests: 'Гостей',
      table: 'Дастархан',
      date: 'Дата и время: ',
    },
  },
  uz: {
    seoTitle: year => `Yangi yil korporativi Toshkentda ${year} — Zar Kebab`,
    seoDescription: 'Zar Kebab’da Yangi yil: Toshkentdagi halol restoranda korporativ, banket va oilaviy ziyofat. Cho‘g‘da shashlik, osh, assorti. Bron: +998 91-509-55-45.',
    seoKeywords: 'Yangi yil korporativ Toshkent, Yangi yilni qayerda nishonlash Toshkent, Yangi yil banketi Toshkent, halol restoran Yangi yil, restoranda korporativ Toshkent, Zar Kebab',
    back: 'Menyuga qaytish',
    eyebrow: year => `Yangi yil ${year} · Toshkent`,
    title: 'Zar Kebab’da Yangi yil dasturxoni va korporativ',
    intro: 'Yangi yilni restoranimizda kutib oling. Jamoa, oila yoki do‘stlaringizni katta dasturxon atrofiga yig‘ing: mangaldan shashlik, to‘y oshi, go‘shtli assortilar va butun davra uchun salatlar. Halol oshxona, Matbuotchilar, 17.',
    book: 'Stol band qilish',
    call: 'Qo‘ng‘iroq qilish',
    telegram: 'Telegramda yozish',
    buildCta: 'Dasturxon tuzish',
    navTitle: 'Yangi yil',
    promoTitle: 'Yangi yil dasturxoni',
    promoText: 'Korporativ, oila yoki do‘stlar: davrangizga mos bayram dasturxonini tuzing va sanani band qiling.',
    tags: ['Halol oshxona', 'Cho‘g‘da shashlik', 'Har kuni 08:00–23:30'],
    countdownLabel: 'Yangi yilgacha',
    countdownDays: days => `${days} kun`,
    countdownArrived: 'Yangi yil muborak!',
    formatsTitle: 'Yangi yil dasturxonimiz kimlar uchun',
    formats: [
      ['Jamoa uchun korporativ', 'Bo‘limdan tortib butun kompaniyagacha. Sana va mehmonlar sonini ayting: stolni tayyorlaymiz va menyuni oldindan kelishamiz, kechqurun faqat bayram qilish qoladi.'],
      ['Oila va do‘stlar', 'Ovqat pishirish va idish yuvishsiz iliq kechki ovqat. Umumiy dasturxonga katta assortilar, osh, salatlar, paxlava bilan choy va kichik mehmonlar uchun bolalar menyusi.'],
      ['Katta davra', 'Sinfdoshlar uchrashuvi, bayram kunlaridagi tug‘ilgan kun yoki do‘stlar bilan oddiy kecha. Hammaga yetadigan bitta umumiy dasturxon.'],
    ],
    builderTitle: 'O‘z dasturxoningizni tuzing',
    builderText: 'Mehmonlar soni va dasturxon kayfiyatini tanlang. Menyumizdagi taomlardan namuna ko‘rsatamiz va bugungi narxlarda hisoblaymiz.',
    guestsLabel: 'Necha mehmon',
    fewer: 'Mehmonlarni kamaytirish',
    more: 'Mehmonlarni ko‘paytirish',
    guestsUnit: guests => `${guests} mehmon`,
    largeParty: `${NEW_YEAR_MAX_GUESTS} dan ortiq mehmonmi? Qo‘ng‘iroq qiling, dasturxonni birga tuzamiz.`,
    styleLabel: 'Dasturxon kayfiyati',
    tables: {
      grill: ['Mangaldan', 'Shashlik assorti, salatlar, nonlar va kompot: davra uchun klassika.'],
      east: ['Sharqona', 'Osh, lyulya kabob, Olot somsa va paxlava bilan choy.'],
      grand: ['Katta bayram', 'Katta shashlik assorti, osh, uch xil salat, mevalar va shirinlik.'],
    },
    total: 'Menyu bo‘yicha jami',
    perGuest: 'Bir mehmonga',
    currency: 'so‘m',
    priceNote: 'Menyuning joriy narxlari bo‘yicha namuna. Zalda hisobga 15% xizmat haqi qo‘shiladi. Tarkib va miqdorni sizga moslaymiz, aniq summani bron paytida tasdiqlaymiz.',
    sendRequest: 'Shu dasturxonni Telegramga yuborish',
    loadError: 'Menyuni yuklab bo‘lmadi. Narxlarni telefon orqali bilishingiz mumkin.',
    retry: 'Qayta urinish',
    emptyTable: 'Bu taomlar hozir mavjud emas. Qo‘ng‘iroq qiling, o‘rniga boshqasini taklif qilamiz.',
    whyTitle: 'Nega Yangi yil Zar Kebab’da',
    why: [
      ['Halol oshxona', 'Barcha go‘shtimiz halol: mol, qo‘y va tovuq.'],
      ['Jonli olov', 'Shashlik va kaboblarni bayramingiz kuni cho‘g‘da pishiramiz.'],
      ['Bir dasturxonda uch oshxona', 'O‘zbek, uyg‘ur va turk: osh, lag‘mon, manti, kaboblar.'],
      ['Qulay to‘lov', 'Naqd, karta yoki QR-kod.'],
    ],
    stepsTitle: 'Qanday band qilinadi',
    steps: ['Telegramda yozing yoki qo‘ng‘iroq qiling', 'Sana, vaqt va mehmonlar sonini ayting', 'Menyu va stolni kelishamiz', 'Bayramga keling'],
    faqTitle: 'Ko‘p beriladigan savollar',
    faq: [
      ['Toshkentda Yangi yil korporativini qayerda o‘tkazish mumkin?', 'Zar Kebab’da: Matbuotchilar ko‘chasi, 17 da joylashgan o‘zbek, uyg‘ur va turk taomlari halol restoranida. Jamoalar, oilalar va do‘stlar davrasini qabul qilamiz: cho‘g‘da shashlik, osh, katta go‘shtli assortilar va umumiy dasturxonga salatlar.'],
      ['Zar Kebab’da Yangi yil dasturxoni qancha turadi?', 'Dasturxon restoran menyusidan tuziladi. Shu sahifadagi kalkulyator mehmonlaringiz soniga mos namunani menyuning joriy narxlarida ko‘rsatadi. Zalda hisobga 15% xizmat haqi qo‘shiladi. Aniq summani bron paytida tasdiqlaymiz.'],
      ['Yangi yilga stolni qanday band qilaman?', 'Telegramda @zarkebab ga yozing yoki +998 91-509-55-45 raqamiga qo‘ng‘iroq qiling. Sana, vaqt va mehmonlar sonini ayting, biz stolni tasdiqlaymiz va menyuni oldindan kelishamiz.'],
      ['Zar Kebab 31-dekabr va 1-yanvarda ishlaydimi?', 'Ha. Bayram kunlari restoran odatdagidek, 08:00 dan 23:30 gacha ishlaydi.'],
      ['Zar Kebab oshxonasi halolmi?', 'Ha. Zar Kebab’dagi barcha go‘sht halol.'],
      ['Bolalar uchun menyu bormi?', 'Ha. Zar Kebab’da bolalar menyusi bor, shuning uchun bayramga butun oila bilan kelish mumkin.'],
      ['Dasturxon tarkibini o‘zgartirsa bo‘ladimi?', 'Ha. Sahifadagi namunalar boshlang‘ich nuqta: taomlar va miqdorni byudjetingiz va mehmonlar didiga moslaymiz. Bolalar uchun bolalar menyusi bor.'],
      ['Qanday to‘lash mumkin?', 'Naqd, karta yoki QR-kod orqali.'],
    ],
    contactTitle: 'Yangi yilga stol band qiling',
    contactText: 'Qaysi sanaga va necha mehmonga stol kerakligini yozing. Javob beramiz va menyuni kelishamiz.',
    address: 'Toshkent, Matbuotchilar, 17',
    hours: 'Har kuni 08:00–23:30, 31-dekabr va 1-yanvar ham',
    yandexMaps: 'Yandex Xaritalar',
    googleMaps: 'Google Maps',
    bot: {
      imageTitle: 'Yangi yil dasturxoni',
      imageFooter: '+998 91-509-55-45 · Matbuotchilar, 17 · zarkebab.uz',
      caption: 'Zar Kebab’dagi Yangi yil dasturxoningiz. Arizangizni oldik, sana va vaqtni aniqlash uchun siz bilan bog‘lanamiz. Tezroq bo‘lishi uchun quyidagi tugma orqali telefon raqamingizni yuboring yoki qo‘ng‘iroq qiling: +998 91-509-55-45.',
      sharePhone: 'Telefon raqamini yuborish',
      thanks: 'Rahmat! Raqamingizni oldik, tez orada bog‘lanamiz.',
      unavailable: 'Hozir dasturxonni tuzib bo‘lmadi. Bizga qo‘ng‘iroq qiling: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Assalomu alaykum! Zar Kebab’da Yangi yil dasturxonini band qilmoqchiman.',
      guests: 'Mehmonlar',
      table: 'Dasturxon',
      date: 'Sana va vaqt: ',
    },
  },
  en: {
    seoTitle: year => `New Year corporate party in Tashkent ${year} — Zar Kebab`,
    seoDescription: 'New Year at Zar Kebab: corporate parties and family dinners at a halal restaurant in Tashkent. Charcoal shashlik, plov, platters. Book: +998 91-509-55-45.',
    seoKeywords: 'New Year corporate party Tashkent, where to celebrate New Year in Tashkent, New Year banquet Tashkent, halal restaurant New Year, team dinner Tashkent, Zar Kebab',
    back: 'Back to menu',
    eyebrow: year => `New Year ${year} · Tashkent`,
    title: 'New Year dastarkhan and corporate parties at Zar Kebab',
    intro: 'Celebrate New Year with us at the restaurant. Bring your team, family or friends to one big dastarkhan, the festive table: shashlik from the grill, wedding plov, meat platters and salads for the whole party. Halal kitchen, 17 Matbuotchilar Street.',
    book: 'Book a table',
    call: 'Call us',
    telegram: 'Message on Telegram',
    buildCta: 'Build your dastarkhan',
    navTitle: 'New Year',
    promoTitle: 'New Year dastarkhan',
    promoText: 'Team, family or friends: build a festive table for your party and book your date.',
    tags: ['Halal kitchen', 'Charcoal shashlik', 'Open daily 08:00–23:30'],
    countdownLabel: 'Until New Year',
    countdownDays: days => `${days} ${days === 1 ? 'day' : 'days'}`,
    countdownArrived: 'Happy New Year!',
    formatsTitle: 'Who our New Year dastarkhan is for',
    formats: [
      ['Corporate party for your team', 'From one department to the whole company. Tell us the date and headcount: we set the table and agree the menu in advance, so the evening is only for celebrating.'],
      ['Family and friends', 'A warm dinner with no cooking and no dishes. Big platters to share, plov, salads, tea with pakhlava and a children\'s menu for the youngest guests.'],
      ['A big group', 'A class reunion, a birthday over the holidays or simply an evening with friends. One shared dastarkhan with plenty for everyone.'],
    ],
    builderTitle: 'Build your dastarkhan',
    builderText: 'Pick the number of guests and the mood of the table. We show an example made of dishes from our menu and add it up at today\'s prices.',
    guestsLabel: 'How many guests',
    fewer: 'Fewer guests',
    more: 'More guests',
    guestsUnit: guests => `${guests} ${guests === 1 ? 'guest' : 'guests'}`,
    largeParty: `More than ${NEW_YEAR_MAX_GUESTS} guests? Call us and we will plan the table together.`,
    styleLabel: 'Mood of the table',
    tables: {
      grill: ['From the grill', 'A shashlik platter, salads, bread and compote: the classic for a group.'],
      east: ['Eastern', 'Plov, lula kebab, Olot samsa and tea with pakhlava.'],
      grand: ['Grand celebration', 'The large shashlik assortment, plov, three salads, fruit and sweets.'],
    },
    total: 'Total at menu prices',
    perGuest: 'Per guest',
    currency: 'UZS',
    priceNote: 'An example at current menu prices. A 15% service charge is added to the bill in the restaurant. We adjust dishes and quantities for you and confirm the exact amount when you book.',
    sendRequest: 'Send this table on Telegram',
    loadError: 'The menu could not be loaded. You can ask for prices by phone.',
    retry: 'Try again',
    emptyTable: 'These dishes are unavailable right now. Call us and we will suggest alternatives.',
    whyTitle: 'Why New Year at Zar Kebab',
    why: [
      ['Halal kitchen', 'All our meat is halal: beef, lamb and chicken.'],
      ['Real fire', 'Shashlik and kebabs are grilled over charcoal on the day of your party.'],
      ['Three cuisines on one table', 'Uzbek, Uyghur and Turkish: plov, lagman, manti and kebabs.'],
      ['Easy payment', 'Cash, card or QR code.'],
    ],
    stepsTitle: 'How to book',
    steps: ['Message us on Telegram or call', 'Tell us the date, time and headcount', 'We agree the menu and the table', 'Come and celebrate'],
    faqTitle: 'Frequently asked questions',
    faq: [
      ['Where can I hold a New Year corporate party in Tashkent?', 'At Zar Kebab, a halal restaurant of Uzbek, Uyghur and Turkish cuisine at 17 Matbuotchilar Street. We welcome teams, families and groups of friends: charcoal shashlik, plov, large meat platters and salads to share.'],
      ['How much does a New Year table at Zar Kebab cost?', 'The table is built from the restaurant menu. The calculator on this page shows an example for your number of guests at current menu prices. A 15% service charge is added to the bill in the restaurant. We confirm the exact amount when you book.'],
      ['How do I book a table for New Year?', 'Message @zarkebab on Telegram or call +998 91-509-55-45. Tell us the date, time and number of guests, and we will confirm the table and agree the menu in advance.'],
      ['Is Zar Kebab open on 31 December and 1 January?', 'Yes. On the holidays the restaurant keeps its usual hours, 08:00 to 23:30.'],
      ['Is the food at Zar Kebab halal?', 'Yes. All meat at Zar Kebab is halal.'],
      ['Is there a menu for children?', 'Yes. Zar Kebab has a children\'s menu, so the whole family can come to the celebration.'],
      ['Can the table be changed?', 'Yes. The examples on this page are a starting point: we change dishes and quantities to fit your budget and your guests. There is a children\'s menu too.'],
      ['How can I pay?', 'Cash, card or QR code.'],
    ],
    contactTitle: 'Book your New Year table',
    contactText: 'Tell us the date and how many guests the table is for. We will reply and agree the menu.',
    address: '17 Matbuotchilar Street, Tashkent',
    hours: 'Open daily 08:00–23:30, including 31 December and 1 January',
    yandexMaps: 'Yandex Maps',
    googleMaps: 'Google Maps',
    bot: {
      imageTitle: 'New Year dastarkhan',
      imageFooter: '+998 91-509-55-45 · 17 Matbuotchilar St · zarkebab.uz',
      caption: 'Your New Year table at Zar Kebab. We have your request and will contact you to agree the date and time. To make it quicker, send your phone number with the button below or call +998 91-509-55-45.',
      sharePhone: 'Send my phone number',
      thanks: 'Thank you! We have your number and will contact you soon.',
      unavailable: 'We could not build the table right now. Please call us: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Hello! I would like to book a New Year table at Zar Kebab.',
      guests: 'Guests',
      table: 'Table',
      date: 'Date and time: ',
    },
  },
}

function pluralRu(count, one, few, many) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

// The New Year event for the shared festive engine (src/lib/festiveTables.js).
export const NEW_YEAR_EVENT = {
  id: 'new-year',
  code: 'ny',
  route: NEW_YEAR_ROUTE,
  url: NEW_YEAR_URL,
  guests: { min: NEW_YEAR_MIN_GUESTS, max: NEW_YEAR_MAX_GUESTS, default: NEW_YEAR_DEFAULT_GUESTS, presets: NEW_YEAR_GUEST_PRESETS },
  tables: NEW_YEAR_TABLES,
  copy: NEW_YEAR_COPY,
  decor: 'garland',
  team: { emoji: '🎄', title: 'Заявка на новогодний дастархан' },
  serviceTypes: ['New Year dastarkhan', 'New Year corporate party', 'Festive group dinner', 'Table reservation'],
  yearFor: newYearFor,
  daysUntil: daysUntilNewYear,
  inSeason: isNewYearSeason,
}

export const clampNewYearGuests = value => clampFestiveGuests(NEW_YEAR_EVENT, value)
export const buildNewYearTable = (table, guests, items) => buildFestiveTable(NEW_YEAR_EVENT, table, guests, items)
export const newYearStartPayload = selection => festiveStartPayload(NEW_YEAR_EVENT, selection)
export const newYearBotUrl = (botUsername, selection) => festiveBotUrl(NEW_YEAR_EVENT, botUsername, selection)
export const newYearRequestText = (lang, request) => festiveRequestText(NEW_YEAR_EVENT, lang, request)
export const newYearSeo = (lang = 'ru', now = Date.now()) => festiveSeo(NEW_YEAR_EVENT, lang, now)
export const newYearJsonLd = options => festiveJsonLd(NEW_YEAR_EVENT, options)

export function parseNewYearStartCommand(text) {
  const command = parseFestiveStart([NEW_YEAR_EVENT], text)
  return command && { tableId: command.tableId, guests: command.guests, lang: command.lang }
}
