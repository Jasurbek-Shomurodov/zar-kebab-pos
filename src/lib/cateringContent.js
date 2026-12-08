// Copy and example orders of the catering page (/catering): corporate meals and event catering
// that Zar Kebab delivers. It is one event of the shared table engine in src/lib/festiveTables.js,
// so the calculator, the Telegram bot's picture and the request to the Team group work as they do
// for the festive pages. Shared by src/pages/CateringPage.jsx (visitors and JS crawlers) and
// scripts/prerender-public-seo.mjs (static HTML), so the visible FAQ and its JSON-LD never drift.
//
// Facts only from docs/business-profile.md and the page the owner published earlier: delivery in
// Tashkent, teams of 10 to 300+, halal, payment methods. No delivery fee, lead time, minimum order
// or zones: the owner has not confirmed any. Prices are never written here; the page sums live
// menu prices.
import { RESTAURANT_UTC_OFFSET_MINUTES } from './dateFormat.js'
import { PUBLIC_SITE_ORIGIN } from './publicSeo.js'

export const CATERING_ROUTE = '/catering'
export const CATERING_URL = `${PUBLIC_SITE_ORIGIN}${CATERING_ROUTE}`
export const CATERING_MIN_GUESTS = 10
export const CATERING_MAX_GUESTS = 300
export const CATERING_DEFAULT_GUESTS = 20
export const CATERING_GUEST_PRESETS = [10, 20, 30, 50, 100, 200]

const CORPORATE_SETS = '/corporate-sets'

// Example orders built from real menu dishes. `key` is the dish link key (external_id). Lunch boxes
// are dealt one a person (`share`); shared dishes are one unit for every `per` people. A dish that
// leaves the public menu simply drops out of the example.
export const CATERING_TABLES = [
  {
    id: 'lunch',
    dishes: [
      { key: 'MI-4NWCJP3CFX', share: [0, 3], base: CORPORATE_SETS }, // Shashlik set
      { key: 'MI-X4MW4ST7TX', share: [1, 3], base: CORPORATE_SETS }, // Chicken kazan kebab
      { key: 'MI-DNG3GWV64D', share: [2, 3], base: CORPORATE_SETS }, // Fried lagman
    ],
  },
  {
    id: 'grill',
    dishes: [
      { key: 'MI-7JXHU3RZ3Z', per: 8 }, // Shashlik assortment
      { key: 'MI-070B9D81C6', per: 4 }, // Greek salad
      { key: 'MI-D61E433220', per: 4 }, // Achichuk
      { key: 'MI-TCRNNQ2W88', per: 4 }, // Assorted bread
      { key: 'MI-F2537BDB86', per: 4 }, // Compote 1.25 l
    ],
  },
  {
    id: 'event',
    dishes: [
      { key: 'MI-C6DZ8DVSLG', per: 4 }, // Osh 1 kg
      { key: 'MI-7JXHU3RZ3Z', per: 8 }, // Shashlik assortment
      { key: 'MI-YGMD7WLQHL', per: 1 }, // Olot samsa
      { key: 'MI-VVBHXAD4ZV', per: 4 }, // Olivier
      { key: 'MI-D61E433220', per: 4 }, // Achichuk
      { key: 'MI-7B75D6C18E', per: 4 }, // Patir
      { key: 'MI-7HFR9ARUWT', per: 10 }, // Fruit platter
      { key: 'MI-NDJ3QG6QPT', per: 4 }, // Pakhlava
      { key: 'MI-F2537BDB86', per: 4 }, // Compote 1.25 l
    ],
  },
]

function pluralRu(count, one, few, many) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

export const CATERING_COPY = {
  ru: {
    seoTitle: 'Кейтеринг и корпоративное питание в Ташкенте | Zar Kebab',
    seoDescription: 'Кейтеринг Zar Kebab в Ташкенте: обеды в офис, ланч-боксы, шашлык и плов для команд и мероприятий. Халяль, расчёт по меню онлайн. +998 91-509-55-45.',
    seoKeywords: 'кейтеринг Ташкент, корпоративное питание Ташкент, обеды в офис Ташкент, доставка обедов, ланч-боксы Ташкент, Zar Kebab, шашлык кейтеринг',
    back: 'Вернуться в меню',
    eyebrow: 'Кейтеринг Zar Kebab',
    title: 'Кейтеринг и корпоративное питание от Zar Kebab',
    intro: 'Горячие обеды, шашлыки, сеты и комплексное питание для офисов, команд, строительных объектов и мероприятий в Ташкенте.',
    buildCta: 'Рассчитать заказ',
    call: 'Позвонить',
    telegram: 'Написать в Telegram',
    teamsLabel: 'Для команд',
    teams: 'от 10 до 300+ гостей',
    tags: ['Доставка по Ташкенту', 'Халяль кухня', 'Меню под ваш бюджет'],
    builderTitle: 'Рассчитайте заказ',
    builderText: 'Выберите число человек и формат. Мы покажем пример из блюд нашего меню и посчитаем сумму по сегодняшним ценам.',
    guestsLabel: 'Сколько человек',
    fewer: 'Меньше человек',
    more: 'Больше человек',
    guestsUnit: guests => `${guests} ${pluralRu(guests, 'человек', 'человека', 'человек')}`,
    largeParty: `Больше ${CATERING_MAX_GUESTS} человек? Позвоните, рассчитаем заказ вместе.`,
    styleLabel: 'Формат',
    tables: {
      lunch: ['Обеды в офис', 'Корпоративные сеты в ланч-боксах, по одному на человека: шашлычный сет, казан-кебаб с курицей и жареный лагман.'],
      grill: ['Шашлык для команды', 'Большое шашлычное ассорти, салаты, лепёшки и компот на общий стол.'],
      event: ['Стол для мероприятия', 'Плов, шашлычное ассорти, олотская самса, салаты, фрукты и сладкое.'],
    },
    total: 'Итого по меню',
    perGuest: 'На человека',
    currency: 'сум',
    priceNote: 'Пример по текущим ценам меню. Состав и количество меняем под вас. Итоговую сумму и условия доставки подтвердим при оформлении заявки.',
    sendRequest: 'Отправить этот расчёт в Telegram',
    loadError: 'Не получилось загрузить меню. Цены можно уточнить по телефону.',
    retry: 'Попробовать ещё раз',
    emptyTable: 'Эти блюда сейчас недоступны. Позвоните, и мы предложим замену.',
    setsLink: 'Все корпоративные сеты с ценами',
    benefitsTitle: 'Почему выбирают Zar Kebab',
    benefits: [
      ['Сытные порции', 'Горячие блюда, шашлыки, супы, салаты и напитки для полноценного обеда.'],
      ['Индивидуальное меню', 'Подберём меню под бюджет, количество сотрудников и формат питания.'],
      ['Удобная доставка', 'Доставляем по Ташкенту в удобное для вас время.'],
      ['Гибкая оплата', 'Наличные, перевод, терминал или договорённость для постоянных клиентов.'],
    ],
    servicesTitle: 'Наши услуги',
    services: [
      ['Корпоративное питание', 'Ежедневные обеды для сотрудников офиса или компании.'],
      ['Питание для строительных и рабочих объектов', 'Комплексное питание 1–3 раза в день для больших команд.'],
      ['Обеды в офис', 'Горячие блюда, сеты и напитки с доставкой.'],
      ['Кейтеринг для мероприятий', 'Шашлыки, закуски, салаты, напитки и сеты для встреч, праздников и банкетов.'],
    ],
    stepsTitle: 'Как оформить заказ',
    steps: ['Оставьте заявку', 'Мы уточним количество человек, бюджет и формат', 'Подготовим меню и предложение', 'Доставим заказ вовремя'],
    faqTitle: 'Частые вопросы',
    faq: [
      ['Где заказать кейтеринг и обеды в офис в Ташкенте?', 'В Zar Kebab, халяль ресторане узбекской, уйгурской и турецкой кухни. Готовим корпоративные обеды в ланч-боксах, шашлык, плов и столы для мероприятий и доставляем по Ташкенту.'],
      ['Сколько стоит кейтеринг от Zar Kebab?', 'Заказ собирается из меню ресторана. Калькулятор на этой странице показывает пример на ваше число человек по текущим ценам меню. Итоговую сумму и условия доставки подтверждаем при оформлении заявки.'],
      ['Как оформить заказ?', 'Напишите в Telegram @zarkebab или позвоните по номеру +998 91-509-55-45. Назовите дату, время, адрес и число человек, и мы подготовим меню и предложение.'],
      ['Что входит в корпоративный сет?', 'Корпоративный сет — это готовый обед в ланч-боксе: горячее блюдо с гарниром, а во многих сетах ещё салат, хлеб и напиток. Состав и цена каждого сета указаны на странице «Корпоративные сеты».'],
      ['Можно изменить состав заказа?', 'Да. Примеры на странице — отправная точка: меняем блюда и количество под ваш бюджет и вкусы команды.'],
      ['Кухня Zar Kebab халяль?', 'Да. Всё мясо в Zar Kebab — халяль.'],
      ['Как можно оплатить?', 'Наличными, переводом, через терминал или по договорённости для постоянных клиентов.'],
    ],
    contactTitle: 'Нужно питание для команды или мероприятия?',
    contactText: 'Напишите нам, сколько человек нужно накормить и какой формат вам подходит. Мы подготовим предложение под ваш бюджет.',
    address: 'Ташкент, Матбуотчилар, 17',
    hours: 'Ежедневно 08:00–23:30',
    bot: {
      imageTitle: 'Кейтеринг',
      imageFooter: '+998 91-509-55-45 · Матбуотчилар, 17 · zarkebab.uz',
      caption: 'Ваш расчёт кейтеринга от Zar Kebab. Мы получили заявку и свяжемся с вами, чтобы уточнить дату, время и адрес. Чтобы было быстрее, отправьте номер телефона кнопкой ниже или позвоните: +998 91-509-55-45.',
      sharePhone: 'Отправить номер телефона',
      thanks: 'Спасибо! Мы получили ваш номер и скоро свяжемся с вами.',
      unavailable: 'Сейчас не получилось собрать расчёт. Позвоните нам: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Здравствуйте! Хочу заказать кейтеринг от Zar Kebab.',
      guests: 'Человек',
      table: 'Формат',
      date: 'Дата, время и адрес: ',
    },
  },
  uz: {
    seoTitle: 'Toshkentda keytering va korporativ ovqatlanish | Zar Kebab',
    seoDescription: 'Zar Kebab keyteringi Toshkentda: ofisga tushlik, lanch-bokslar, jamoa va tadbirlar uchun shashlik va osh. Halol, menyu bo‘yicha onlayn hisob. +998 91-509-55-45.',
    seoKeywords: 'keytering Toshkent, korporativ ovqatlanish Toshkent, ofisga tushlik, tushlik yetkazib berish, lanch-boks Toshkent, Zar Kebab, shashlik keytering',
    back: 'Menyuga qaytish',
    eyebrow: 'Zar Kebab keytering',
    title: 'Zar Kebab keytering va korporativ ovqatlanish',
    intro: 'Toshkentdagi ofislar, jamoalar, qurilish obyektlari va tadbirlar uchun issiq tushliklar, shashliklar, setlar va kompleks ovqatlanish.',
    buildCta: 'Buyurtmani hisoblash',
    call: 'Qo‘ng‘iroq qilish',
    telegram: 'Telegramda yozish',
    teamsLabel: 'Jamoalar uchun',
    teams: '10 dan 300+ mehmongacha',
    tags: ['Toshkent bo‘ylab yetkazish', 'Halol oshxona', 'Byudjetingizga mos menyu'],
    builderTitle: 'Buyurtmani hisoblang',
    builderText: 'Odamlar soni va formatni tanlang. Menyumizdagi taomlardan namuna ko‘rsatamiz va bugungi narxlarda hisoblaymiz.',
    guestsLabel: 'Necha kishi',
    fewer: 'Kishilarni kamaytirish',
    more: 'Kishilarni ko‘paytirish',
    guestsUnit: guests => `${guests} kishi`,
    largeParty: `${CATERING_MAX_GUESTS} dan ortiq kishimi? Qo‘ng‘iroq qiling, buyurtmani birga hisoblaymiz.`,
    styleLabel: 'Format',
    tables: {
      lunch: ['Ofisga tushlik', 'Lanch-boksdagi korporativ setlar, har kishiga bittadan: shashlik seti, tovuqli qozon kabob va qovurma lag‘mon.'],
      grill: ['Jamoa uchun shashlik', 'Umumiy dasturxonga katta shashlik assorti, salatlar, nonlar va kompot.'],
      event: ['Tadbir dasturxoni', 'Osh, shashlik assorti, Olot somsa, salatlar, mevalar va shirinlik.'],
    },
    total: 'Menyu bo‘yicha jami',
    perGuest: 'Bir kishiga',
    currency: 'so‘m',
    priceNote: 'Menyuning joriy narxlari bo‘yicha namuna. Tarkib va miqdorni sizga moslaymiz. Yakuniy summa va yetkazib berish shartlarini ariza paytida tasdiqlaymiz.',
    sendRequest: 'Shu hisobni Telegramga yuborish',
    loadError: 'Menyuni yuklab bo‘lmadi. Narxlarni telefon orqali bilishingiz mumkin.',
    retry: 'Qayta urinish',
    emptyTable: 'Bu taomlar hozir mavjud emas. Qo‘ng‘iroq qiling, o‘rniga boshqasini taklif qilamiz.',
    setsLink: 'Barcha korporativ setlar narxlari bilan',
    benefitsTitle: 'Nega Zar Kebab tanlanadi',
    benefits: [
      ['To‘yimli porsiyalar', 'To‘liq tushlik uchun issiq taomlar, shashliklar, sho‘rvalar, salatlar va ichimliklar.'],
      ['Individual menyu', 'Menyuni byudjet, xodimlar soni va ovqatlanish formatiga moslab tuzamiz.'],
      ['Qulay yetkazib berish', 'Toshkent bo‘ylab sizga qulay vaqtda yetkazamiz.'],
      ['Moslashuvchan to‘lov', 'Naqd, o‘tkazma, terminal yoki doimiy mijozlar uchun kelishuv asosida.'],
    ],
    servicesTitle: 'Xizmatlarimiz',
    services: [
      ['Korporativ ovqatlanish', 'Ofis yoki kompaniya xodimlari uchun har kungi tushliklar.'],
      ['Qurilish va ish obyektlari uchun ovqatlanish', 'Katta jamoalar uchun kuniga 1–3 mahal kompleks ovqatlanish.'],
      ['Ofisga tushlik', 'Issiq taomlar, setlar va ichimliklar yetkazib berish bilan.'],
      ['Tadbirlar uchun keytering', 'Uchrashuv, bayram va banketlar uchun shashliklar, gazaklar, salatlar, ichimliklar va setlar.'],
    ],
    stepsTitle: 'Buyurtma qanday beriladi',
    steps: ['Ariza qoldiring', 'Odamlar soni, byudjet va formatni aniqlaymiz', 'Menyu va taklif tayyorlaymiz', 'Buyurtmani o‘z vaqtida yetkazamiz'],
    faqTitle: 'Ko‘p beriladigan savollar',
    faq: [
      ['Toshkentda keytering va ofisga tushlikni qayerdan buyurtma qilish mumkin?', 'Zar Kebab’dan: o‘zbek, uyg‘ur va turk taomlari halol restoranidan. Lanch-boksdagi korporativ tushliklar, shashlik, osh va tadbirlar uchun dasturxon tayyorlaymiz va Toshkent bo‘ylab yetkazamiz.'],
      ['Zar Kebab keyteringi qancha turadi?', 'Buyurtma restoran menyusidan tuziladi. Shu sahifadagi kalkulyator odamlaringiz soniga mos namunani menyuning joriy narxlarida ko‘rsatadi. Yakuniy summa va yetkazib berish shartlarini ariza paytida tasdiqlaymiz.'],
      ['Buyurtma qanday beriladi?', 'Telegramda @zarkebab ga yozing yoki +998 91-509-55-45 raqamiga qo‘ng‘iroq qiling. Sana, vaqt, manzil va odamlar sonini ayting, biz menyu va taklif tayyorlaymiz.'],
      ['Korporativ setga nima kiradi?', 'Korporativ set — lanch-boksdagi tayyor tushlik: garnirli issiq taom, ko‘p setlarda yana salat, non va ichimlik. Har bir setning tarkibi va narxi «Korporativ setlar» sahifasida ko‘rsatilgan.'],
      ['Buyurtma tarkibini o‘zgartirsa bo‘ladimi?', 'Ha. Sahifadagi namunalar boshlang‘ich nuqta: taomlar va miqdorni byudjetingiz va jamoangiz didiga moslaymiz.'],
      ['Zar Kebab oshxonasi halolmi?', 'Ha. Zar Kebab’dagi barcha go‘sht halol.'],
      ['Qanday to‘lash mumkin?', 'Naqd, o‘tkazma, terminal orqali yoki doimiy mijozlar uchun kelishuv asosida.'],
    ],
    contactTitle: 'Jamoa yoki tadbir uchun ovqat kerakmi?',
    contactText: 'Necha kishini ovqatlantirish kerakligini va qaysi format mos kelishini yozing. Byudjetingizga mos taklif tayyorlaymiz.',
    address: 'Toshkent, Matbuotchilar, 17',
    hours: 'Har kuni 08:00–23:30',
    bot: {
      imageTitle: 'Keytering',
      imageFooter: '+998 91-509-55-45 · Matbuotchilar, 17 · zarkebab.uz',
      caption: 'Zar Kebab keyteringi bo‘yicha hisobingiz. Arizangizni oldik, sana, vaqt va manzilni aniqlash uchun siz bilan bog‘lanamiz. Tezroq bo‘lishi uchun quyidagi tugma orqali telefon raqamingizni yuboring yoki qo‘ng‘iroq qiling: +998 91-509-55-45.',
      sharePhone: 'Telefon raqamini yuborish',
      thanks: 'Rahmat! Raqamingizni oldik, tez orada bog‘lanamiz.',
      unavailable: 'Hozir hisobni tuzib bo‘lmadi. Bizga qo‘ng‘iroq qiling: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Assalomu alaykum! Zar Kebab’dan keytering buyurtma qilmoqchiman.',
      guests: 'Kishi',
      table: 'Format',
      date: 'Sana, vaqt va manzil: ',
    },
  },
  en: {
    seoTitle: 'Catering and corporate meals in Tashkent | Zar Kebab',
    seoDescription: 'Zar Kebab catering in Tashkent: office lunches, lunch boxes, shashlik and plov for teams and events. Halal, priced from the menu online. +998 91-509-55-45.',
    seoKeywords: 'catering Tashkent, corporate meals Tashkent, office lunch Tashkent, lunch delivery Tashkent, lunch boxes Tashkent, Zar Kebab, shashlik catering',
    back: 'Back to menu',
    eyebrow: 'Zar Kebab catering',
    title: 'Catering and corporate meals from Zar Kebab',
    intro: 'Hot lunches, shashlik, sets and full meal plans for offices, teams, construction sites and events in Tashkent.',
    buildCta: 'Price your order',
    call: 'Call us',
    telegram: 'Message on Telegram',
    teamsLabel: 'For teams',
    teams: 'from 10 to 300+ guests',
    tags: ['Delivery across Tashkent', 'Halal kitchen', 'A menu for your budget'],
    builderTitle: 'Price your order',
    builderText: 'Pick the number of people and a format. We show an example made of dishes from our menu and add it up at today\'s prices.',
    guestsLabel: 'How many people',
    fewer: 'Fewer people',
    more: 'More people',
    guestsUnit: guests => `${guests} ${guests === 1 ? 'person' : 'people'}`,
    largeParty: `More than ${CATERING_MAX_GUESTS} people? Call us and we will price the order together.`,
    styleLabel: 'Format',
    tables: {
      lunch: ['Office lunches', 'Corporate sets in lunch boxes, one a person: the shashlik set, chicken kazan kebab and fried lagman.'],
      grill: ['Shashlik for a team', 'The large shashlik assortment, salads, bread and compote to share.'],
      event: ['Event table', 'Plov, the shashlik assortment, Olot samsa, salads, fruit and sweets.'],
    },
    total: 'Total at menu prices',
    perGuest: 'Per person',
    currency: 'UZS',
    priceNote: 'An example at current menu prices. We adjust dishes and quantities for you. The final amount and delivery terms are confirmed when you place the request.',
    sendRequest: 'Send this estimate on Telegram',
    loadError: 'The menu could not be loaded. You can ask for prices by phone.',
    retry: 'Try again',
    emptyTable: 'These dishes are unavailable right now. Call us and we will suggest alternatives.',
    setsLink: 'All corporate sets with prices',
    benefitsTitle: 'Why teams choose Zar Kebab',
    benefits: [
      ['Generous portions', 'Hot dishes, shashlik, soups, salads and drinks for a complete lunch.'],
      ['A menu made for you', 'We build the menu around your budget, headcount and meal format.'],
      ['Convenient delivery', 'We deliver across Tashkent at the time that suits you.'],
      ['Flexible payment', 'Cash, bank transfer, card terminal or an agreement for regular clients.'],
    ],
    servicesTitle: 'Our services',
    services: [
      ['Corporate meals', 'Daily lunches for an office or company team.'],
      ['Meals for construction and work sites', 'Full meals one to three times a day for large crews.'],
      ['Office lunches', 'Hot dishes, sets and drinks, delivered.'],
      ['Event catering', 'Shashlik, starters, salads, drinks and sets for meetings, celebrations and banquets.'],
    ],
    stepsTitle: 'How to order',
    steps: ['Send a request', 'We confirm headcount, budget and format', 'We prepare a menu and an offer', 'We deliver on time'],
    faqTitle: 'Frequently asked questions',
    faq: [
      ['Where can I order catering and office lunches in Tashkent?', 'From Zar Kebab, a halal restaurant of Uzbek, Uyghur and Turkish cuisine. We prepare corporate lunches in lunch boxes, shashlik, plov and tables for events, and deliver across Tashkent.'],
      ['How much does Zar Kebab catering cost?', 'An order is built from the restaurant menu. The calculator on this page shows an example for your headcount at current menu prices. The final amount and delivery terms are confirmed when you place the request.'],
      ['How do I place an order?', 'Message @zarkebab on Telegram or call +998 91-509-55-45. Tell us the date, time, address and number of people, and we will prepare a menu and an offer.'],
      ['What is in a corporate set?', 'A corporate set is a ready lunch in a lunch box: a hot dish with a side, and in many sets a salad, bread and a drink as well. The contents and price of each set are on the Corporate sets page.'],
      ['Can the order be changed?', 'Yes. The examples on this page are a starting point: we change dishes and quantities to fit your budget and your team.'],
      ['Is the food at Zar Kebab halal?', 'Yes. All meat at Zar Kebab is halal.'],
      ['How can I pay?', 'Cash, bank transfer, card terminal or an agreement for regular clients.'],
    ],
    contactTitle: 'Need food for a team or an event?',
    contactText: 'Tell us how many people to feed and which format suits you. We will prepare an offer for your budget.',
    address: 'Matbuotchilar 17, Tashkent',
    hours: 'Open daily 08:00–23:30',
    bot: {
      imageTitle: 'Catering',
      imageFooter: '+998 91-509-55-45 · 17 Matbuotchilar St · zarkebab.uz',
      caption: 'Your catering estimate from Zar Kebab. We have your request and will contact you to agree the date, time and address. To make it quicker, send your phone number with the button below or call +998 91-509-55-45.',
      sharePhone: 'Send my phone number',
      thanks: 'Thank you! We have your number and will contact you soon.',
      unavailable: 'We could not build the estimate right now. Please call us: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Hello! I would like to order catering from Zar Kebab.',
      guests: 'People',
      table: 'Format',
      date: 'Date, time and address: ',
    },
  },
}

// The catering event for the shared table engine (src/lib/festiveTables.js). It is not a holiday:
// it has no season, countdown or ornament, and the home page never promotes it as one.
export const CATERING_EVENT = {
  id: 'catering',
  code: 'ct',
  route: CATERING_ROUTE,
  url: CATERING_URL,
  guests: { min: CATERING_MIN_GUESTS, max: CATERING_MAX_GUESTS, default: CATERING_DEFAULT_GUESTS, presets: CATERING_GUEST_PRESETS },
  tables: CATERING_TABLES,
  copy: CATERING_COPY,
  decor: '',
  team: {
    emoji: '🍱',
    title: 'Заявка на кейтеринг',
    tableLabel: 'Формат',
    followUp: 'Свяжитесь с клиентом, чтобы уточнить дату, время и адрес.',
  },
  serviceTypes: ['Catering', 'Corporate catering', 'Office lunch delivery', 'Event catering'],
  serviceSchemaType: 'FoodService',
  // The picture's corner label: the current year in Tashkent.
  yearFor: (now = Date.now()) => new Date(Number(now) + RESTAURANT_UTC_OFFSET_MINUTES * 60_000).getUTCFullYear(),
  daysUntil: () => 0,
  inSeason: () => false,
}
