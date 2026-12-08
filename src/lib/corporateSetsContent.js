// Copy and example orders of the corporate sets page (/corporate-sets): lunch boxes for a team.
// One event of the shared table engine in src/lib/festiveTables.js, so the calculator, the Telegram
// bot's picture and the request to the Team group work as they do for the New Year and catering
// pages. The page itself stays the public menu's section page (src/pages/PublicMenu.jsx); this adds
// its hero and team calculator (src/components/CorporateSetsIntro.jsx).
//
// No minimum order, delivery fee, lead time or zone is written here: the owner has not confirmed
// any. Prices are never written here; the calculator sums the prices the menu shows.
import { RESTAURANT_UTC_OFFSET_MINUTES } from './dateFormat.js'
import { PUBLIC_SITE_ORIGIN } from './publicSeo.js'

export const CORPORATE_SETS_ROUTE = '/corporate-sets'
export const CORPORATE_SETS_URL = `${PUBLIC_SITE_ORIGIN}${CORPORATE_SETS_ROUTE}`
export const CORPORATE_SETS_MAX_GUESTS = 300

const set = (key, index, of) => ({ key, share: [index, of], base: CORPORATE_SETS_ROUTE })
const mix = keys => keys.map((key, index) => set(key, index, keys.length))

// Every person gets exactly one set; the sets of a mix are dealt in turn. `key` is the dish link
// key (external_id). A set that leaves the public menu simply drops out.
export const CORPORATE_SETS_TABLES = [
  {
    id: 'mix',
    dishes: mix([
      'MI-4NWCJP3CFX', // Shashlik set
      'MI-UV92AKM7R7', // Chicken mangal
      'MI-DNG3GWV64D', // Fried lagman
      'MI-WE28LPJ6LQ', // Chicken say
      'MI-X4MW4ST7TX', // Chicken kazan kebab
      'MI-YR7DLX9ART', // Beef say
      'MI-9XFBLXN6KK', // Chicken kebab
      'MI-TWBM5RUFCM', // Beefsteak
      'MI-84ZKRK4ZKL', // Meatball kebab
    ]),
  },
  {
    id: 'chicken',
    dishes: mix(['MI-UV92AKM7R7', 'MI-WE28LPJ6LQ', 'MI-X4MW4ST7TX', 'MI-9XFBLXN6KK']),
  },
  {
    id: 'meat',
    dishes: mix(['MI-4NWCJP3CFX', 'MI-YR7DLX9ART', 'MI-TWBM5RUFCM', 'MI-84ZKRK4ZKL']),
  },
]

function pluralRu(count, one, few, many) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

export const CORPORATE_SETS_COPY = {
  ru: {
    seoTitle: 'Корпоративные сеты — Zar Kebab',
    seoDescription: 'Корпоративные сеты Zar Kebab в Ташкенте: готовые обеды в ланч-боксах для команды. Расчёт на ваше число человек онлайн. +998 91-509-55-45.',
    seoKeywords: 'корпоративные сеты Ташкент, ланч-боксы Ташкент, обеды в офис, Zar Kebab',
    eyebrow: 'Обеды для команды · Ташкент',
    title: 'Корпоративные сеты',
    intro: 'Готовые обеды в ланч-боксах, по одному на человека. Выберите число человек, и мы соберём набор и посчитаем сумму по ценам меню.',
    buildCta: 'Рассчитать на команду',
    seeSets: 'Смотреть все сеты',
    call: 'Позвонить',
    tags: ['Один сет на человека', 'Халяль кухня', 'Заявка в Telegram'],
    builderTitle: 'Рассчитайте обед на команду',
    builderText: 'Укажите число человек и выберите набор. Каждому достаётся один сет, сумма считается по ценам меню.',
    guestsLabel: 'Сколько человек',
    fewer: 'Меньше человек',
    more: 'Больше человек',
    guestsUnit: guests => `${guests} ${pluralRu(guests, 'человек', 'человека', 'человек')}`,
    largeParty: `Больше ${CORPORATE_SETS_MAX_GUESTS} человек? Позвоните, рассчитаем заказ вместе.`,
    styleLabel: 'Набор',
    tables: {
      mix: ['Ассорти сетов', 'Все сеты по очереди, чтобы каждый нашёл обед по вкусу.'],
      chicken: ['Сеты с курицей', 'Курица на мангале, курица сай, казан-кебаб с курицей и куриный кебаб.'],
      meat: ['Мясные сеты', 'Шашлычный сет, говядина сай, бифштекс и тефтели-кебаб.'],
    },
    total: 'Итого по меню',
    perGuest: 'На человека',
    currency: 'сум',
    priceNote: 'Расчёт по ценам меню. Сеты и количество меняем под вас. Итоговую сумму и условия подтвердим при оформлении заявки.',
    sendRequest: 'Отправить этот расчёт в Telegram',
    loadError: 'Не получилось загрузить меню. Цены можно уточнить по телефону.',
    retry: 'Попробовать ещё раз',
    emptyTable: 'Эти сеты сейчас недоступны. Позвоните, и мы предложим замену.',
    allSets: 'Все сеты',
    bot: {
      imageTitle: 'Корпоративные сеты',
      imageFooter: '+998 91-509-55-45 · Матбуотчилар, 17 · zarkebab.uz',
      caption: 'Ваш расчёт корпоративных сетов от Zar Kebab. Мы получили заявку и свяжемся с вами, чтобы уточнить дату, время и адрес. Чтобы было быстрее, отправьте номер телефона кнопкой ниже или позвоните: +998 91-509-55-45.',
      sharePhone: 'Отправить номер телефона',
      thanks: 'Спасибо! Мы получили ваш номер и скоро свяжемся с вами.',
      unavailable: 'Сейчас не получилось собрать расчёт. Позвоните нам: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Здравствуйте! Хочу заказать корпоративные сеты Zar Kebab.',
      guests: 'Человек',
      table: 'Набор',
      date: 'Дата, время и адрес: ',
    },
  },
  uz: {
    seoTitle: 'Korporativ setlar — Zar Kebab',
    seoDescription: 'Toshkentda Zar Kebab korporativ setlari: jamoa uchun lanch-boksdagi tayyor tushliklar. Kishi soniga qarab onlayn hisob. +998 91-509-55-45.',
    seoKeywords: 'korporativ setlar Toshkent, lanch-boks Toshkent, ofisga tushlik, Zar Kebab',
    eyebrow: 'Jamoa uchun tushlik · Toshkent',
    title: 'Korporativ setlar',
    intro: 'Lanch-boksdagi tayyor tushliklar, har kishiga bittadan. Kishi sonini tanlang, biz to‘plam tuzib, summani menyu narxlarida hisoblaymiz.',
    buildCta: 'Jamoa uchun hisoblash',
    seeSets: 'Barcha setlarni ko‘rish',
    call: 'Qo‘ng‘iroq qilish',
    tags: ['Har kishiga bitta set', 'Halol oshxona', 'Telegram orqali buyurtma'],
    builderTitle: 'Jamoa tushligini hisoblang',
    builderText: 'Kishi sonini kiriting va to‘plamni tanlang. Har kishiga bitta set, summa menyu narxlarida hisoblanadi.',
    guestsLabel: 'Necha kishi',
    fewer: 'Kamroq kishi',
    more: 'Ko‘proq kishi',
    guestsUnit: guests => `${guests} kishi`,
    largeParty: `${CORPORATE_SETS_MAX_GUESTS} dan ortiq kishimi? Qo‘ng‘iroq qiling, buyurtmani birga hisoblaymiz.`,
    styleLabel: 'To‘plam',
    tables: {
      mix: ['Setlar assortisi', 'Barcha setlar navbat bilan, har kim o‘ziga yoqqanini topadi.'],
      chicken: ['Tovuqli setlar', 'Mangalda tovuq, tovuq say, tovuqli qozon kabob va tovuq kabob.'],
      meat: ['Go‘shtli setlar', 'Shashlik seti, mol go‘shtli say, bifshteks va tefteli kabob.'],
    },
    total: 'Menyu bo‘yicha jami',
    perGuest: 'Bir kishiga',
    currency: 'so‘m',
    priceNote: 'Hisob menyu narxlarida. Setlar va sonini sizga moslab o‘zgartiramiz. Yakuniy summa va shartlarni buyurtmani rasmiylashtirishda tasdiqlaymiz.',
    sendRequest: 'Bu hisobni Telegramga yuborish',
    loadError: 'Menyuni yuklab bo‘lmadi. Narxlarni telefon orqali bilib olishingiz mumkin.',
    retry: 'Qayta urinish',
    emptyTable: 'Bu setlar hozir mavjud emas. Qo‘ng‘iroq qiling, o‘rniga boshqasini taklif qilamiz.',
    allSets: 'Barcha setlar',
    bot: {
      imageTitle: 'Korporativ setlar',
      imageFooter: '+998 91-509-55-45 · Matbuotchilar, 17 · zarkebab.uz',
      caption: 'Zar Kebab korporativ setlari bo‘yicha hisobingiz. Buyurtmangizni oldik, sana, vaqt va manzilni aniqlash uchun bog‘lanamiz. Tezroq bo‘lishi uchun quyidagi tugma orqali telefon raqamingizni yuboring yoki qo‘ng‘iroq qiling: +998 91-509-55-45.',
      sharePhone: 'Telefon raqamini yuborish',
      thanks: 'Rahmat! Raqamingizni oldik, tez orada bog‘lanamiz.',
      unavailable: 'Hozir hisobni tuzib bo‘lmadi. Bizga qo‘ng‘iroq qiling: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Assalomu alaykum! Zar Kebab korporativ setlariga buyurtma bermoqchiman.',
      guests: 'Kishi soni',
      table: 'To‘plam',
      date: 'Sana, vaqt va manzil: ',
    },
  },
  en: {
    seoTitle: 'Corporate sets — Zar Kebab',
    seoDescription: 'Zar Kebab corporate sets in Tashkent: ready lunch boxes for your team. Price your headcount online. +998 91-509-55-45.',
    seoKeywords: 'corporate sets Tashkent, lunch boxes Tashkent, office lunch, Zar Kebab',
    eyebrow: 'Team lunches · Tashkent',
    title: 'Corporate sets',
    intro: 'Ready lunches in lunch boxes, one a person. Pick your headcount and we put a selection together and add it up at menu prices.',
    buildCta: 'Price it for my team',
    seeSets: 'See all sets',
    call: 'Call us',
    tags: ['One set a person', 'Halal kitchen', 'Request in Telegram'],
    builderTitle: 'Price lunch for your team',
    builderText: 'Enter the number of people and pick a selection. Everyone gets one set, added up at menu prices.',
    guestsLabel: 'How many people',
    fewer: 'Fewer people',
    more: 'More people',
    guestsUnit: guests => `${guests} ${guests === 1 ? 'person' : 'people'}`,
    largeParty: `More than ${CORPORATE_SETS_MAX_GUESTS} people? Call us and we will price the order together.`,
    styleLabel: 'Selection',
    tables: {
      mix: ['Assorted sets', 'Every set in turn, so everyone finds a lunch they like.'],
      chicken: ['Chicken sets', 'Chicken mangal, chicken say, chicken kazan kebab and chicken kebab.'],
      meat: ['Meat sets', 'Shashlik set, beef say, beefsteak and meatball kebab.'],
    },
    total: 'Total at menu prices',
    perGuest: 'Per person',
    currency: 'UZS',
    priceNote: 'Added up at menu prices. We adjust the sets and quantities for you. The final amount and terms are confirmed when you place the request.',
    sendRequest: 'Send this estimate in Telegram',
    loadError: 'We could not load the menu. You can ask for prices by phone.',
    retry: 'Try again',
    emptyTable: 'These sets are not available right now. Call us and we will suggest another.',
    allSets: 'All sets',
    bot: {
      imageTitle: 'Corporate sets',
      imageFooter: '+998 91-509-55-45 · 17 Matbuotchilar St · zarkebab.uz',
      caption: 'Your corporate sets estimate from Zar Kebab. We have your request and will contact you to agree the date, time and address. To make it quicker, send your phone number with the button below or call +998 91-509-55-45.',
      sharePhone: 'Send my phone number',
      thanks: 'Thank you! We have your number and will contact you soon.',
      unavailable: 'We could not build the estimate right now. Please call us: +998 91-509-55-45.',
    },
    request: {
      greeting: 'Hello! I would like to order Zar Kebab corporate sets.',
      guests: 'People',
      table: 'Selection',
      date: 'Date, time and address: ',
    },
  },
}

// Not a holiday: no season, countdown or ornament, and the home page never promotes it as one.
export const CORPORATE_SETS_EVENT = {
  id: 'corporate-sets',
  code: 'cs',
  route: CORPORATE_SETS_ROUTE,
  url: CORPORATE_SETS_URL,
  guests: { min: 1, max: CORPORATE_SETS_MAX_GUESTS, default: 10, presets: [5, 10, 20, 30, 50, 100] },
  tables: CORPORATE_SETS_TABLES,
  copy: CORPORATE_SETS_COPY,
  decor: '',
  team: {
    emoji: '🍱',
    title: 'Заявка на корпоративные сеты',
    tableLabel: 'Набор',
    followUp: 'Свяжитесь с клиентом, чтобы уточнить дату, время и адрес.',
  },
  serviceTypes: ['Corporate lunch sets', 'Office lunch delivery'],
  serviceSchemaType: 'FoodService',
  yearFor: (now = Date.now()) => new Date(Number(now) + RESTAURANT_UTC_OFFSET_MINUTES * 60_000).getUTCFullYear(),
  daysUntil: () => 0,
  inSeason: () => false,
}
