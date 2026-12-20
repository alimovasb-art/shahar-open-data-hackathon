import type { Lang } from "./types";

const ru = {
  wkTitle: "Пешая доступность",
  wkLead: "Сколько жителей идут до ближайшего объекта дольше 15 минут по улицам и тротуарам.",
  wkFar: "жителей живут дальше 15 минут пешком {to}",
  wkFarAll: "жителей не имеют в 15 минутах пешком сразу школы, сада, поликлиники и парка",
  wkTo_school: "от школы", wkTo_kindergarten: "от детского сада", wkTo_clinic: "от поликлиники или больницы", wkTo_park: "от парка",
  wkPeople: "человек", wkMedian: "медиана пути пешком", wkMin: "{m} мин", wkOsm: "школ на карте OSM",
  wkIn15: "В 15 минутах пешком", wkShareOf: "доля жителей", wkCityTick: "отметка — весь город",
  wkK_school: "Школа", wkK_kindergarten: "Детский сад", wkK_clinic: "Поликлиника", wkK_park: "Парк", wkK_m15: "Всё сразу",
  wkShow: "Показать здания в 3D", wkHide: "Скрыть с карты",
  wkLegend: "Минут пешком до", wkLegendAll: "Сколько из четырёх в 15 минутах", wkKindAria: "До чего считать минуты",
  wkHint: "Нажмите на здание — маршруты до школы, сада и поликлиники",
  wkHintFar: "Приблизьте район — появятся здания",
  wkBld: "Здание · {h} м", wkBldNoH: "Здание", wkWalkTo: "Пешком по улицам до ближайших",
  wkNone: "нет в 30 минутах", wkNoStreet: "Рядом нет улиц в данных OSM", wkLoading: "Считаем маршруты…", wkClose: "Закрыть",
  wkCatch: "Улицы в 5, 10 и 15 минутах пешком отсюда",
  wk3d: "Ташкент в 3D", wk3dAria: "Ташкент в 3D: здания и пешая доступность до школ, садов и поликлиник",
  wkX3d: "3D-слои", wkX3dOff: "Собрать слои", wkX3dBusy: "Загружаем квартал…",
  wkX3dHint: "Шесть слоёв одного квадрата 1 км · потяните карту, чтобы повернуть",
  plSat: "Спутник", plSatS: "Sentinel-2 · 2025",
  plGreen: "Зелень и вода", plGreenS: "под кронами {p} территории",
  plWalk_school: "Пешком до школы", plWalk_kindergarten: "Пешком до сада", plWalk_clinic: "Пешком до поликлиники", plWalk_park: "Пешком до парка",
  plWalkS: "{p} жителей — дальше 15 минут",
  plPop: "Жители", plPopS: "≈ {n} чел. · модель по объёму зданий",
  plRoads: "Улицы, школы, сады, клиники", plRoadsS: "{km} км улиц · школ {s} · садов {k} · клиник {c}",
  plBld: "Здания", plBldS: "{n} · контуры и высоты",
  wkSrc: "Расстояния — по графу улиц и тротуаров OpenStreetMap (декабрь 2026), 80 м в минуту. Школы, сады и клиники — точки OSM, поэтому это оценка: где проходы не нанесены, путь выходит длиннее. Жители по ячейкам 90 м — модель: население района распределено по объёму зданий; число людей — доля, умноженная на население района по SIAT.",
};
type Key = keyof typeof ru;

const uz: Record<Key, string> = {
  wkTitle: "Piyoda yetib borish",
  wkLead: "Qancha aholi eng yaqin obyektgacha ko‘cha va yo‘laklar bo‘ylab 15 daqiqadan ko‘proq yuradi.",
  wkFar: "aholi {to} 15 daqiqadan uzoq piyoda masofada yashaydi",
  wkFarAll: "aholining 15 daqiqalik piyoda masofasida maktab, bog‘cha, poliklinika va park birga yo‘q",
  wkTo_school: "maktabdan", wkTo_kindergarten: "bog‘chadan", wkTo_clinic: "poliklinika yoki shifoxonadan", wkTo_park: "parkdan",
  wkPeople: "kishi", wkMedian: "piyoda yo‘l medianasi", wkMin: "{m} daq", wkOsm: "OSM xaritasidagi maktablar",
  wkIn15: "15 daqiqalik piyoda masofada", wkShareOf: "aholi ulushi", wkCityTick: "belgi — butun shahar",
  wkK_school: "Maktab", wkK_kindergarten: "Bog‘cha", wkK_clinic: "Poliklinika", wkK_park: "Park", wkK_m15: "Hammasi birga",
  wkShow: "Binolarni 3D ko‘rsatish", wkHide: "Xaritadan olib tashlash",
  wkLegend: "Piyoda daqiqalar:", wkLegendAll: "To‘rttadan nechtasi 15 daqiqada", wkKindAria: "Daqiqalarni nimagacha hisoblash",
  wkHint: "Binoni bosing — maktab, bog‘cha va poliklinikagacha yo‘llar",
  wkHintFar: "Tumanni yaqinlashtiring — binolar paydo bo‘ladi",
  wkBld: "Bino · {h} m", wkBldNoH: "Bino", wkWalkTo: "Eng yaqinlarigacha ko‘chalar bo‘ylab piyoda",
  wkNone: "30 daqiqada yo‘q", wkNoStreet: "OSM ma’lumotlarida yaqin atrofda ko‘cha yo‘q", wkLoading: "Yo‘llar hisoblanmoqda…", wkClose: "Yopish",
  wkCatch: "Bu yerdan 5, 10 va 15 daqiqalik piyoda ko‘chalar",
  wk3d: "Toshkent 3D", wk3dAria: "Toshkent 3D: binolar va maktab, bog‘cha, poliklinikagacha piyoda yetib borish",
  wkX3d: "3D qatlamlar", wkX3dOff: "Qatlamlarni yig‘ish", wkX3dBusy: "Mavze yuklanmoqda…",
  wkX3dHint: "1 km kvadratning olti qatlami · aylantirish uchun xaritani torting",
  plSat: "Sun’iy yo‘ldosh", plSatS: "Sentinel-2 · 2025",
  plGreen: "Yashillik va suv", plGreenS: "hududning {p} qismi daraxtlar soyasida",
  plWalk_school: "Maktabgacha piyoda", plWalk_kindergarten: "Bog‘chagacha piyoda", plWalk_clinic: "Poliklinikagacha piyoda", plWalk_park: "Parkgacha piyoda",
  plWalkS: "aholining {p} qismi 15 daqiqadan uzoqda",
  plPop: "Aholi", plPopS: "≈ {n} kishi · binolar hajmi bo‘yicha model",
  plRoads: "Ko‘chalar, maktablar, bog‘chalar, klinikalar", plRoadsS: "{km} km ko‘cha · maktab {s} · bog‘cha {k} · klinika {c}",
  plBld: "Binolar", plBldS: "{n} · konturlar va balandliklar",
  wkSrc: "Masofalar OpenStreetMap ko‘cha va yo‘laklar grafi bo‘yicha (2026-yil dekabr), daqiqasiga 80 m. Maktab, bog‘cha va klinikalar — OSM nuqtalari, shuning uchun bu baho: o‘tish joylari chizilmagan joyda yo‘l uzunroq chiqadi. 90 m katakchalar bo‘yicha aholi — model: tuman aholisi binolar hajmi bo‘yicha taqsimlangan; kishilar soni — ulushning SIAT bo‘yicha tuman aholisiga ko‘paytmasi.",
};

const en: Record<Key, string> = {
  wkTitle: "Walking access",
  wkLead: "How many residents walk more than 15 minutes along streets and pavements to the nearest one.",
  wkFar: "of residents live more than 15 minutes' walk {to}",
  wkFarAll: "of residents do not have a school, kindergarten, clinic and park all within 15 minutes on foot",
  wkTo_school: "from a school", wkTo_kindergarten: "from a kindergarten", wkTo_clinic: "from a clinic or hospital", wkTo_park: "from a park",
  wkPeople: "people", wkMedian: "median walk", wkMin: "{m} min", wkOsm: "schools on the OSM map",
  wkIn15: "Within 15 minutes on foot", wkShareOf: "share of residents", wkCityTick: "tick: whole city",
  wkK_school: "School", wkK_kindergarten: "Kindergarten", wkK_clinic: "Clinic", wkK_park: "Park", wkK_m15: "All four",
  wkShow: "Show buildings in 3D", wkHide: "Hide from the map",
  wkLegend: "Minutes on foot to", wkLegendAll: "How many of the four within 15 min", wkKindAria: "Count minutes to",
  wkHint: "Click a building for walking routes to a school, kindergarten and clinic",
  wkHintFar: "Zoom into a district to see the buildings",
  wkBld: "Building · {h} m", wkBldNoH: "Building", wkWalkTo: "On foot along the streets to the nearest",
  wkNone: "none within 30 min", wkNoStreet: "No street nearby in the OSM data", wkLoading: "Finding routes…", wkClose: "Close",
  wkCatch: "Streets within 5, 10 and 15 minutes' walk of here",
  wk3d: "Tashkent in 3D", wk3dAria: "Tashkent in 3D: buildings and walking access to schools, kindergartens and clinics",
  wkX3d: "3D layers", wkX3dOff: "Put the layers back", wkX3dBusy: "Loading the block…",
  wkX3dHint: "Six layers of one 1 km square · drag the map to turn it",
  plSat: "Satellite", plSatS: "Sentinel-2 · 2025",
  plGreen: "Greenery and water", plGreenS: "{p} of the land under tree crowns",
  plWalk_school: "On foot to a school", plWalk_kindergarten: "On foot to a kindergarten", plWalk_clinic: "On foot to a clinic", plWalk_park: "On foot to a park",
  plWalkS: "{p} of residents beyond 15 minutes",
  plPop: "Residents", plPopS: "≈ {n} people · model by building volume",
  plRoads: "Streets, schools, kindergartens, clinics", plRoadsS: "{km} km of streets · schools {s} · kindergartens {k} · clinics {c}",
  plBld: "Buildings", plBldS: "{n} · outlines and heights",
  wkSrc: "Distances follow the OpenStreetMap graph of streets and pavements (December 2026), at 80 m a minute. Schools, kindergartens and clinics are OSM points, so this is an estimate: where passages are not mapped, the walk comes out longer. Residents per 90 m cell are a model: the district population spread over building volume; the number of people is the share times the district population from SIAT.",
};

const DICT: Record<Lang, Record<Key, string>> = { ru, uz, en };
export type WKey = Key;
export function tw(lang: Lang, key: Key, vars?: Record<string, string | number>) {
  let s = DICT[lang][key] ?? ru[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
