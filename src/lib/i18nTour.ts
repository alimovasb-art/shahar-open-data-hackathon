// Text of the guided tour (components/Tour.tsx). The Uzbek wording is a working translation, not proofread by a native editor.
import type { Lang } from "./types";

export const TOUR_IDS = ["country", "countryDash", "index", "city", "search", "district", "sim", "walk", "routes", "layers", "census", "upload", "export"] as const;
export type TourId = (typeof TOUR_IDS)[number];
type Text = { t: string; d: string };
type Dict = { ui: { start: string; startAria: string; back: string; next: string; done: string; close: string; of: string; query: string }; steps: Record<TourId, Text> };

const ru: Dict = {
  ui: { start: "Тур", startAria: "Тур по всем функциям", back: "Назад", next: "Далее", done: "Готово", close: "Закрыть тур", of: "{i} из {n}", query: "Юнус" },
  steps: {
    country: { t: "Shahar Pulse", d: "Официальная статистика Узбекистана на карте. 14 регионов окрашены по росту населения: наведите курсор — появится значение, нажмите — откроется регион. Тур покажет все функции; листайте кнопками или стрелками ← →." },
    countryDash: { t: "Узбекистан в цифрах", d: "Все показатели регионов на одном экране: население, школы и сады, здоровье, жильё и доходы, климат и воздух, сравнение с соседями. Нажмите на регион в любом графике — он откроется на карте." },
    index: { t: "Индекс нагрузки", d: "Сравнивает регионы от 0 до 100: рост числа школьников, ученики на школу, охват садами, миграция, врачи, жаркие дни. Веса можно менять — рейтинг и карта пересчитаются сразу." },
    city: { t: "Ташкент", d: "12 районов. Цвет района — выбранный показатель: рост, ученики на школу, охват садами или индекс. В панели — прогноз населения и пешая доступность." },
    search: { t: "Поиск", d: "Район, школа, сад или больница по названию или номеру. Выберите строку — карта перейдёт к объекту." },
    district: { t: "Район в 3D", d: "Школы, сады, поликлиники и больницы района. Вблизи объекты становятся 3D-моделями; кнопки сверху включают и выключают виды объектов." },
    sim: { t: "Новый жилой дом", d: "Поставьте точку на карте района и укажите число квартир: калькулятор покажет, сколько появится детей, сколько мест в школах и садах им нужно и что уже есть рядом." },
    walk: { t: "Ташкент в 3D", d: "Каждое из 257 тысяч зданий окрашено по минутам пешком до ближайшей школы — по настоящим улицам и тротуарам. Внизу можно выбрать сад, поликлинику, парк или все четыре сразу." },
    routes: { t: "Маршруты от дома", d: "Нажмите на любое здание: появятся пешие маршруты до ближайших школы, сада и поликлиники и время в пути." },
    layers: { t: "3D-слои", d: "Квадрат 1 км разобран на шесть пластин: спутник, зелень и вода, минуты пешком, жители, улицы с объектами и здания. Потяните карту, чтобы повернуть." },
    census: { t: "Перепись 2026 и прогноз", d: "Кнопка «Аналитика» открывает эту вкладку. Районы в объёме: высота и цвет — выбранный показатель, «Пуск» проигрывает годы с 2010 до прогноза на 2035 год. Ниже — пешая доступность, загрузка школ к 2030 году, возраст, газ, врачи, аварии сетей и новая застройка по спутнику." },
    upload: { t: "Ваши данные", d: "Загрузите GeoJSON или CSV с координатами — здесь открыт пример. Объекты появляются на модели, по районам и на карте, рядом — сколько жителей живёт в 500 м. Файл не покидает браузер." },
    export: { t: "Выгрузка и языки", d: "Excel со всеми цифрами и PDF со всеми вкладками. Русский, узбекский и английский; адресная строка хранит вид, поэтому ссылка откроет то же место. Тур можно пройти снова кнопкой «Тур»." },
  },
};

const uz: Dict = {
  ui: { start: "Tur", startAria: "Barcha imkoniyatlar boʻyicha tur", back: "Orqaga", next: "Keyingi", done: "Tayyor", close: "Turni yopish", of: "{i} / {n}", query: "Yunus" },
  steps: {
    country: { t: "Shahar Pulse", d: "Oʻzbekistonning rasmiy statistikasi xaritada. 14 ta hudud aholi oʻsishi boʻyicha boʻyalgan: kursorni olib boring — qiymat chiqadi, bosing — hudud ochiladi. Tur barcha imkoniyatlarni koʻrsatadi; tugmalar yoki ← → strelkalari bilan oʻting." },
    countryDash: { t: "Oʻzbekiston raqamlarda", d: "Hududlarning barcha koʻrsatkichlari bitta ekranda: aholi, maktab va bogʻchalar, sogʻliq, uy-joy va daromad, iqlim va havo, qoʻshnilar bilan taqqoslash. Istalgan grafikda hududni bosing — u xaritada ochiladi." },
    index: { t: "Yuklama indeksi", d: "Hududlarni 0 dan 100 gacha taqqoslaydi: oʻquvchilar sonining oʻsishi, maktabdagi oʻquvchilar, bogʻcha qamrovi, migratsiya, shifokorlar, issiq kunlar. Vaznlarni oʻzgartirish mumkin — reyting va xarita darhol qayta hisoblanadi." },
    city: { t: "Toshkent", d: "12 ta tuman. Tuman rangi — tanlangan koʻrsatkich: oʻsish, maktabdagi oʻquvchilar, bogʻcha qamrovi yoki indeks. Panelda — aholi prognozi va piyoda yetib borish." },
    search: { t: "Qidiruv", d: "Tuman, maktab, bogʻcha yoki shifoxona nomi yoki raqami boʻyicha. Qatorni tanlang — xarita obyektga oʻtadi." },
    district: { t: "Tuman 3D koʻrinishda", d: "Tumandagi maktablar, bogʻchalar, poliklinika va shifoxonalar. Yaqindan obyektlar 3D modelga aylanadi; yuqoridagi tugmalar obyekt turlarini yoqadi va oʻchiradi." },
    sim: { t: "Yangi turar-joy uyi", d: "Tuman xaritasida nuqta qoʻying va xonadonlar sonini kiriting: kalkulyator nechta bola paydo boʻlishini, ularga maktab va bogʻchalarda qancha joy kerakligini va yaqinda nima borligini koʻrsatadi." },
    walk: { t: "Toshkent 3D", d: "257 mingta binoning har biri eng yaqin maktabgacha piyoda necha daqiqa ekaniga qarab boʻyalgan — haqiqiy koʻcha va yoʻlaklar boʻyicha. Pastda bogʻcha, poliklinika, bogʻ yoki toʻrttasini birdan tanlash mumkin." },
    routes: { t: "Uydan yoʻnalishlar", d: "Istalgan binoni bosing: eng yaqin maktab, bogʻcha va poliklinikagacha piyoda yoʻnalishlar va yoʻl vaqti chiqadi." },
    layers: { t: "3D qatlamlar", d: "1 km kvadrat oltita plastinkaga ajratilgan: sunʼiy yoʻldosh, yashillik va suv, piyoda daqiqalar, aholi, obyektli koʻchalar va binolar. Aylantirish uchun xaritani torting." },
    census: { t: "Roʻyxat 2026 va prognoz", d: "«Tahlil» tugmasi shu varaqni ochadi. Tumanlar hajmda: balandlik va rang — tanlangan koʻrsatkich, «Boshlash» 2010 yildan 2035 yil prognozigacha yillarni koʻrsatadi. Pastda — piyoda yetib borish, 2030 yilgacha maktablar yuklamasi, yosh, gaz, shifokorlar, tarmoq avariyalari va sunʼiy yoʻldosh boʻyicha yangi qurilish." },
    upload: { t: "Sizning maʼlumotlaringiz", d: "Koordinatali GeoJSON yoki CSV yuklang — bu yerda namuna ochilgan. Obyektlar modelda, tumanlar boʻyicha va xaritada paydo boʻladi, yonida — 500 m ichida qancha aholi yashashi. Fayl brauzerdan chiqmaydi." },
    export: { t: "Yuklab olish va tillar", d: "Barcha raqamlar bilan Excel va barcha varaqlar bilan PDF. Rus, oʻzbek va ingliz tillari; manzil satri koʻrinishni saqlaydi, havola oʻsha joyni ochadi. Turni «Tur» tugmasi bilan qayta koʻrish mumkin." },
  },
};

const en: Dict = {
  ui: { start: "Tour", startAria: "Tour of every feature", back: "Back", next: "Next", done: "Done", close: "Close the tour", of: "{i} of {n}", query: "Yunus" },
  steps: {
    country: { t: "Shahar Pulse", d: "Official statistics of Uzbekistan on a map. The 14 regions are coloured by population growth: hover for the value, click to open a region. The tour shows every feature; use the buttons or the ← → keys." },
    countryDash: { t: "Uzbekistan in figures", d: "Every regional indicator on one screen: population, schools and kindergartens, health, housing and incomes, climate and air, the neighbouring countries. Click a region in any chart to open it on the map." },
    index: { t: "Pressure index", d: "Compares regions from 0 to 100: growth in school-age children, pupils per school, preschool coverage, migration, doctors, hot days. The weights can be changed; the ranking and the map follow at once." },
    city: { t: "Tashkent", d: "12 districts. A district's colour is the chosen indicator: growth, pupils per school, preschool coverage or the index. The panel holds the population forecast and walking access." },
    search: { t: "Search", d: "A district, school, kindergarten or hospital by name or number. Pick a line and the map goes to it." },
    district: { t: "A district in 3D", d: "The district's schools, kindergartens, clinics and hospitals. Close up, the facilities become 3D models; the buttons at the top switch each kind on and off." },
    sim: { t: "A new housing block", d: "Put a point on the district map and enter the number of flats: the calculator shows how many children will come, how many school and kindergarten places they need and what is already nearby." },
    walk: { t: "Tashkent in 3D", d: "Each of the 257 thousand buildings is coloured by the minutes on foot to the nearest school, along real streets and pavements. Below, switch to kindergartens, clinics, parks or all four." },
    routes: { t: "Routes from a home", d: "Click any building: walking routes to the nearest school, kindergarten and clinic appear, with the time on foot." },
    layers: { t: "3D layers", d: "A 1 km square pulled apart into six plates: satellite, greenery and water, minutes on foot, residents, streets with facilities, and buildings. Drag the map to turn it." },
    census: { t: "Census 2026 and forecast", d: "The Analytics button opens this tab. The districts in 3D: height and colour are the chosen indicator, and Play runs the years from 2010 to the 2035 forecast. Below: walking access, school load by 2030, age, gas, doctors, network outages and new built-up land from the satellite." },
    upload: { t: "Your own data", d: "Upload a GeoJSON or a CSV with coordinates; a sample is open here. The objects appear on the model, by district and on the map, with the residents within 500 m. The file never leaves the browser." },
    export: { t: "Downloads and languages", d: "Excel with every figure and a PDF with every tab. Russian, Uzbek and English; the address bar keeps the view, so a link opens the same place. Run the tour again with the Tour button." },
  },
};

const DICT: Record<Lang, Dict> = { ru, uz, en };
export const tourText = (lang: Lang) => DICT[lang];
