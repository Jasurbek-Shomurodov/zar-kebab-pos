// The chef's sample two-week menu for corporate catering, shown on /corporate-sets
// (src/components/CorporateWeekMenu.jsx). It is the menu of the printed offer: breakfast and dinner
// repeat every week, lunch runs over two weeks. Dish names only, in three languages.
//
// No price, cost, weight, minimum order or delivery fee is written here: the price, the number of
// portions and the delivery time are agreed in the contract.
import { RESTAURANT_UTC_OFFSET_MINUTES } from './dateFormat.js'

export const CORPORATE_MENU_DAYS = 14
export const CORPORATE_MEALS = ['breakfast', 'lunch', 'dinner']

// key: [uz, ru, en]
const DISHES = {
  oatPorridge: ['Sutli suli bo‘tqasi', 'Овсяная каша на молоке', 'Oat porridge with milk'],
  omelette: ['Klassik omlet', 'Классический омлет', 'Classic omelette'],
  semolina: ['Sutli manna bo‘tqasi', 'Манная каша на молоке', 'Semolina porridge with milk'],
  potatoPancake: ['Kartoshka va tuxumli quymoq', 'Оладьи из картофеля с яйцом', 'Potato and egg pancakes'],
  curdPancake: ['Tvorogli quymoq', 'Творожные оладьи', 'Cottage cheese pancakes'],
  shakshuka: ['Shakshuka', 'Шакшука', 'Shakshuka'],
  eggsButterJam: ['2 ta qaynatilgan tuxum, sariyog‘, murabbo', '2 варёных яйца, сливочное масло, варенье', '2 boiled eggs, butter, jam'],
  potatoHerbs: ['Kartoshka, ko‘kat', 'Картофель, зелень', 'Potatoes, herbs'],
  eggsJam: ['2 ta qaynatilgan tuxum, murabbo', '2 варёных яйца, варенье', '2 boiled eggs, jam'],
  yogurt: ['Qatiq', 'Катык', 'Katyk yogurt'],
  eggJam: ['Qaynatilgan tuxum, murabbo', 'Варёное яйцо, варенье', 'Boiled egg, jam'],
  eggsApple: ['2 ta qaynatilgan tuxum, olma', '2 варёных яйца, яблоко', '2 boiled eggs, apple'],
  breadCoffee: ['Non, qahva (200 ml)', 'Лепёшка, кофе (200 мл)', 'Bread, coffee (200 ml)'],

  legMash: ['Tovuq oyog‘i va kartoshka pyuresi', 'Куриная ножка с картофельным пюре', 'Chicken leg with mashed potatoes'],
  jarkopRice: ['Tovuq jarkopi va guruch', 'Жаркоп из курицы с рисом', 'Chicken jarkop with rice'],
  dimlama: ['Dimlama', 'Димлама', 'Dimlama'],
  plov: ['Osh', 'Плов', 'Plov'],
  cutletBuckwheat: ['Tovuq kotleti va grechka', 'Куриная котлета с гречкой', 'Chicken cutlet with buckwheat'],
  sayRice: ['Tovuq sayi va guruch', 'Куриный сай с рисом', 'Chicken say with rice'],
  meatballMash: ['Tefteli va kartoshka pyuresi', 'Тефтели с картофельным пюре', 'Meatballs with mashed potatoes'],
  filletRice: ['Tovuq filesi, guruch va sous', 'Куриное филе, рис и соус', 'Chicken fillet, rice and sauce'],
  meatballRice: ['Tefteli, guruch va sous', 'Тефтели, рис и соус', 'Meatballs, rice and sauce'],
  legBuckwheat: ['Tovuq oyog‘i, grechka va sous', 'Куриная ножка, гречка и соус', 'Chicken leg, buckwheat and sauce'],
  lagman: ['Lag‘mon', 'Лагман', 'Lagman'],
  cutletMash: ['Tovuq kotleti va kartoshka pyuresi', 'Куриная котлета с картофельным пюре', 'Chicken cutlet with mashed potatoes'],
  mastava: ['Mastava', 'Мастава', 'Mastava'],
  lentilSoup: ['Yasmiq sho‘rva', 'Чечевичный суп', 'Lentil soup'],
  chickenSoup: ['Tovuq sho‘rva', 'Куриный суп', 'Chicken soup'],
  meatballSoup: ['Tefteli sho‘rva', 'Суп с тефтелями', 'Meatball soup'],
  shurpa: ['Sho‘rva', 'Шурпа', 'Shurpa'],
  achichuk: ['Achichuq', 'Ачичук', 'Achichuk salad'],
  cabbageSalad: ['Karam salati', 'Салат из капусты', 'Cabbage salad'],
  freshSalad: ['Yangi sabzavotlar salati', 'Салат из свежих овощей', 'Fresh vegetable salad'],
  beetSalad: ['Lavlagi salati', 'Салат из свёклы', 'Beetroot salad'],
  breadCompote: ['Non, kompot', 'Лепёшка, компот', 'Bread, compote'],

  friedLagman: ['Qovurma lag‘mon', 'Жареный лагман', 'Fried lagman'],
  chickpeaStew: ['No‘xatli tovuq dimlamasi', 'Тушёная курица с нутом', 'Chicken and chickpea stew'],
  meatballPasta: ['Tefteli va sousli makaron', 'Тефтели с макаронами в соусе', 'Meatballs with pasta in sauce'],
  jarkopPotato: ['Tovuq jarkopi va kartoshka', 'Жаркоп из курицы с картофелем', 'Chicken jarkop with potatoes'],
  mashkichiri: ['Moshkichiri', 'Машкичири', 'Mashkichiri'],
  filletShashlikBuckwheat: ['Tovuq file shashligi va grechka', 'Шашлык из куриного филе с гречкой', 'Chicken fillet shashlik with buckwheat'],
  cabbageCarrotSalad: ['Karam-sabzi salati', 'Салат из капусты и моркови', 'Cabbage and carrot salad'],
  cabbageCarrotYogurt: ['Karam-sabzi salati, qatiq', 'Салат из капусты и моркови, катык', 'Cabbage and carrot salad, katyk'],
  tea: ['Choy (200 ml)', 'Чай (200 мл)', 'Tea (200 ml)'],
  breadTea: ['Non, choy (200 ml)', 'Лепёшка, чай (200 мл)', 'Bread, tea (200 ml)'],
}

// Monday first. Each meal is [main, ...sides] as dish keys.
const BREAKFASTS = [
  ['oatPorridge', 'eggsButterJam', 'breadCoffee'],
  ['omelette', 'potatoHerbs', 'breadCoffee'],
  ['semolina', 'eggsJam', 'breadCoffee'],
  ['potatoPancake', 'yogurt', 'breadCoffee'],
  ['curdPancake', 'eggJam', 'breadCoffee'],
  ['oatPorridge', 'eggsApple', 'breadCoffee'],
  ['shakshuka', 'yogurt', 'breadCoffee'],
]

const LUNCHES = [
  ['legMash', 'mastava', 'achichuk', 'breadCompote'],
  ['jarkopRice', 'lentilSoup', 'cabbageSalad', 'breadCompote'],
  ['dimlama', 'chickenSoup', 'freshSalad', 'breadCompote'],
  ['plov', 'meatballSoup', 'achichuk', 'breadCompote'],
  ['cutletBuckwheat', 'shurpa', 'beetSalad', 'breadCompote'],
  ['sayRice', 'lentilSoup', 'cabbageSalad', 'breadCompote'],
  ['meatballMash', 'mastava', 'beetSalad', 'breadCompote'],
  ['filletRice', 'chickenSoup', 'cabbageSalad', 'breadCompote'],
  ['meatballRice', 'mastava', 'freshSalad', 'breadCompote'],
  ['legBuckwheat', 'shurpa', 'achichuk', 'breadCompote'],
  ['plov', 'lentilSoup', 'cabbageSalad', 'breadCompote'],
  ['lagman', 'chickenSoup', 'beetSalad', 'breadCompote'],
  ['dimlama', 'meatballSoup', 'achichuk', 'breadCompote'],
  ['cutletMash', 'chickenSoup', 'cabbageSalad', 'breadCompote'],
]

const DINNERS = [
  ['friedLagman', 'cabbageCarrotSalad', 'tea'],
  ['chickpeaStew', 'achichuk', 'breadTea'],
  ['sayRice', 'cabbageCarrotSalad', 'breadTea'],
  ['meatballPasta', 'beetSalad', 'tea'],
  ['jarkopPotato', 'cabbageSalad', 'breadTea'],
  ['mashkichiri', 'cabbageCarrotYogurt', 'tea'],
  ['filletShashlikBuckwheat', 'achichuk', 'breadTea'],
]

const LANG_INDEX = { uz: 0, ru: 1, en: 2 }

const WEEKDAYS = {
  uz: ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'],
  ru: ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
}

function dishName(key, lang) {
  return DISHES[key][LANG_INDEX[lang] ?? LANG_INDEX.ru]
}

function meal(keys, lang) {
  const [main, ...sides] = keys.map(key => dishName(key, lang))
  return { main, sides }
}

function wrapDay(index) {
  const whole = Math.trunc(Number(index)) || 0
  return ((whole % CORPORATE_MENU_DAYS) + CORPORATE_MENU_DAYS) % CORPORATE_MENU_DAYS
}

// One day of the two-week menu in the reader's language. `index` 0 is Monday of week 1.
export function corporateMenuDay(index, lang = 'ru') {
  const day = wrapDay(index)
  const weekday = day % 7
  return {
    index: day,
    week: day < 7 ? 1 : 2,
    weekday: (WEEKDAYS[lang] || WEEKDAYS.ru)[weekday],
    meals: {
      breakfast: meal(BREAKFASTS[weekday], lang),
      lunch: meal(LUNCHES[day], lang),
      dinner: meal(DINNERS[weekday], lang),
    },
  }
}

export function corporateMenuDays(lang = 'ru') {
  return Array.from({ length: CORPORATE_MENU_DAYS }, (_, index) => corporateMenuDay(index, lang))
}

// Which day of the two-week menu the restaurant's calendar is on (Tashkent time). Weeks alternate,
// counted from Monday 5 January 1970.
export function corporateMenuDayIndex(now = Date.now()) {
  const localDay = Math.floor((Number(now) + RESTAURANT_UTC_OFFSET_MINUTES * 60_000) / 86_400_000)
  return wrapDay(localDay - 4)
}

export const CORPORATE_WEEK_COPY = {
  ru: {
    todayEyebrow: 'Меню от шеф-повара',
    todayTitle: 'Сегодня в меню',
    todayText: 'Завтрак, обед и ужин на каждый день. Выберите день, чтобы увидеть, что получит команда.',
    dayPicker: 'День недели',
    week: number => `${number}-я неделя`,
    meals: { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин' },
    today: 'Сегодня',
    facts: [
      ['3 приёма пищи', 'Завтрак, обед и ужин или только обед'],
      ['Суп каждый обед', 'Горячее, суп, салат, лепёшка и компот'],
      ['Меню на 14 дней', 'Обеды расписаны на две недели вперёд'],
      ['Новое меню каждый месяц', 'Обновляем по пожеланиям сотрудников'],
    ],
    weekEyebrow: 'Меню на две недели',
    weekTitle: 'Что будет есть ваша команда',
    weekText: 'Каждый день новое меню. Нажмите на карточку, чтобы открыть день целиком.',
    pause: 'Пауза',
    play: 'Продолжить',
    carouselLabel: 'Меню на 14 дней',
    openDay: (weekday, week) => `Открыть: ${weekday}, ${week}-я неделя`,
    plansEyebrow: 'Тарифы питания',
    plansTitle: 'Сколько раз в день?',
    plans: [
      ['1', 'Только обед', 'Привозим к обеденному перерыву.'],
      ['3', 'Завтрак, обед и ужин', 'Три времени доставки согласуем заранее.'],
      ['5', 'Пять приёмов пищи', 'Меню и время доставки подстраиваем под смены.'],
    ],
    plansNote: 'Цену, число порций и время доставки закрепляем в договоре.',
    stepsEyebrow: 'Доставка',
    stepsTitle: 'К каждой смене вовремя',
    steps: [
      ['Точное время', 'Согласуем адрес, время перерыва и кто принимает заказ.'],
      ['Число порций', 'Заранее определяем, кто и когда подтверждает число порций.'],
      ['Работаем по договору', 'ООО «ZARKEBAB». Порядок решения вопросов закрепляем в договоре.'],
      ['Пробный заказ', 'Закажите обед на один день и оцените вкус, порцию, упаковку и время доставки.'],
    ],
    trialCta: 'Рассчитать пробный обед',
  },
  uz: {
    todayEyebrow: 'Bosh oshpaz menyusi',
    todayTitle: 'Bugungi menyu',
    todayText: 'Har kuni nonushta, tushlik va kechki ovqat. Jamoangiz nima yeyishini ko‘rish uchun kunni tanlang.',
    dayPicker: 'Hafta kuni',
    week: number => `${number}-hafta`,
    meals: { breakfast: 'Nonushta', lunch: 'Tushlik', dinner: 'Kechki ovqat' },
    today: 'Bugun',
    facts: [
      ['Kuniga 3 mahal', 'Nonushta, tushlik va kechki ovqat yoki faqat tushlik'],
      ['Har tushlikda sho‘rva', 'Asosiy taom, sho‘rva, salat, non va kompot'],
      ['14 kunlik menyu', 'Tushliklar ikki haftaga oldindan tuzilgan'],
      ['Har oy yangi menyu', 'Xodimlaringiz xohishiga ko‘ra yangilaymiz'],
    ],
    weekEyebrow: 'Ikki haftalik menyu',
    weekTitle: 'Jamoangiz nima yeydi',
    weekText: 'Har kuni yangi menyu. Kunni to‘liq ochish uchun kartochkani bosing.',
    pause: 'Pauza',
    play: 'Davom ettirish',
    carouselLabel: '14 kunlik menyu',
    openDay: (weekday, week) => `Ochish: ${weekday}, ${week}-hafta`,
    plansEyebrow: 'Ovqatlanish tariflari',
    plansTitle: 'Kuniga necha mahal?',
    plans: [
      ['1', 'Faqat tushlik', 'Tushlik tanaffusiga yetkazamiz.'],
      ['3', 'Nonushta, tushlik va kechki ovqat', 'Uchta vaqtni oldindan kelishamiz.'],
      ['5', 'Besh mahal ovqat', 'Menyu va yetkazish vaqtini smenalarga moslaymiz.'],
    ],
    plansNote: 'Narx, porsiyalar soni va yetkazish vaqtini shartnomada belgilaymiz.',
    stepsEyebrow: 'Yetkazib berish',
    stepsTitle: 'Har bir smenaga o‘z vaqtida',
    steps: [
      ['Aniq vaqt', 'Manzil, tanaffus vaqti va buyurtmani kim qabul qilishini kelishamiz.'],
      ['Porsiyalar soni', 'Porsiyalar sonini kim va qachon tasdiqlashini oldindan belgilaymiz.'],
      ['Shartnoma asosida', '«ZARKEBAB» MChJ. Muammoni hal qilish tartibini shartnomada belgilaymiz.'],
      ['Sinov buyurtmasi', 'Bir kunlik tushlikni buyurtma qiling: ta’m, porsiya, qadoq va yetkazish vaqtini o‘zingiz baholang.'],
    ],
    trialCta: 'Sinov tushligini hisoblash',
  },
  en: {
    todayEyebrow: 'The chef’s menu',
    todayTitle: 'On today’s menu',
    todayText: 'Breakfast, lunch and dinner for every day. Pick a day to see what your team gets.',
    dayPicker: 'Day of the week',
    week: number => `Week ${number}`,
    meals: { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' },
    today: 'Today',
    facts: [
      ['3 meals a day', 'Breakfast, lunch and dinner, or lunch only'],
      ['Soup with every lunch', 'Main dish, soup, salad, bread and compote'],
      ['A 14-day menu', 'Lunches are planned two weeks ahead'],
      ['A new menu every month', 'Updated to what your staff ask for'],
    ],
    weekEyebrow: 'The two-week menu',
    weekTitle: 'What your team will eat',
    weekText: 'A new menu every day. Tap a card to open the whole day.',
    pause: 'Pause',
    play: 'Play',
    carouselLabel: 'The 14-day menu',
    openDay: (weekday, week) => `Open ${weekday}, week ${week}`,
    plansEyebrow: 'Meal plans',
    plansTitle: 'How many meals a day?',
    plans: [
      ['1', 'Lunch only', 'Delivered for the lunch break.'],
      ['3', 'Breakfast, lunch and dinner', 'We agree the three delivery times in advance.'],
      ['5', 'Five meals a day', 'Menu and delivery times fitted to your shifts.'],
    ],
    plansNote: 'The price, number of portions and delivery times are set in the contract.',
    stepsEyebrow: 'Delivery',
    stepsTitle: 'On time for every shift',
    steps: [
      ['An exact time', 'We agree the address, the break time and who receives the order.'],
      ['Number of portions', 'We settle in advance who confirms the number of portions, and when.'],
      ['Under a contract', 'ZARKEBAB LLC. How any problem is handled is written into the contract.'],
      ['A trial order', 'Order lunch for one day and judge the taste, portion, packaging and delivery time yourself.'],
    ],
    trialCta: 'Price a trial lunch',
  },
}
