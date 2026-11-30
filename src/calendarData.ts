import { Solar } from 'lunar-javascript';

export interface HourLuck {
  top: string;
  bottom: string;
  luck: '吉' | '凶';
}

export interface CalendarDayInfo {
  year: number;
  month: number;
  day: number;
  monthEn: string;
  monthCn: string;
  weekdayEn: string;
  weekdayCn: string;
  // Left flank (图1/图2)
  nextSolarTermDate: string; // e.g. "1.20"
  nextSolarTermEn: string;   // e.g. "MAJOR COLD"
  nextSolarTermCn: string;   // e.g. "大寒"
  // Right flank (图1/图2)
  lunarMonthEn: string;      // e.g. "ELEVENTH MONTH"
  lunarDayNum: string;       // e.g. "26"
  lunarShortCn: string;      // e.g. "冬月廿六"
  // Center badge (干支 / 节气印章)
  ganZhiYear: string;        // e.g. "乙巳"
  ganZhiDay: string;         // e.g. "丙丁"
  badgeSub: string;          // e.g. "SNAKE"
  // 12 shichen lucky/unlucky
  hours: HourLuck[];
  // Yi / Ji items (Chinese + English for Bauhaus style)
  yiCn: string[];
  jiCn: string[];
  yiEn: string[];
  jiEn: string[];
  // Directions of Gods
  godHappiness: string;      // e.g. "SE"
  godNobility: string;       // e.g. "NE"
  godWealth: string;         // e.g. "N"
  // 4 Zodiacs of the day
  zodiacs: string[];         // e.g. ["羊", "蛇", "狗", "鼠"]
  // Daily lucky phrase (Chinese for scratch-off, English for Bauhaus ticket)
  luckyPhrase: string;
  luckyPhraseEn: string;
  luckyHoursSummary: string;
  luckyHoursPair: [string, string];
  fortuneLevel: '上吉' | '中吉' | '平吉';
}

const MONTHS_EN = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];
const MONTHS_CN = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月',
];
const LUNAR_MONTHS_EN: Record<number, string> = {
  1: 'FIRST MONTH', 2: 'SECOND MONTH', 3: 'THIRD MONTH', 4: 'FOURTH MONTH',
  5: 'FIFTH MONTH', 6: 'SIXTH MONTH', 7: 'SEVENTH MONTH', 8: 'EIGHTH MONTH',
  9: 'NINTH MONTH', 10: 'TENTH MONTH', 11: 'ELEVENTH MONTH', 12: 'TWELFTH MONTH',
};
const WEEKDAYS_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEKDAYS_EN = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

const SOLAR_TERMS_EN: Record<string, string> = {
  小寒: 'MINOR COLD', 大寒: 'MAJOR COLD', 立春: 'START OF SPRING', 雨水: 'RAIN WATER',
  惊蛰: 'AWAKENING', 惊蟄: 'AWAKENING', 春分: 'SPRING EQUINOX', 清明: 'CLEAR & BRIGHT',
  谷雨: 'GRAIN RAIN', 穀雨: 'GRAIN RAIN', 立夏: 'START OF SUMMER', 小满: 'GRAIN BUDS',
  小滿: 'GRAIN BUDS', 芒种: 'GRAIN IN EAR', 芒種: 'GRAIN IN EAR', 夏至: 'SUMMER SOLSTICE',
  小暑: 'MINOR HEAT', 大暑: 'MAJOR HEAT', 立秋: 'START OF AUTUMN', 处暑: 'END OF HEAT',
  處暑: 'END OF HEAT', 白露: 'WHITE DEW', 秋分: 'AUTUMN EQUINOX', 寒露: 'COLD DEW',
  霜降: 'FROST DESCENT', 立冬: 'START OF WINTER', 小雪: 'MINOR SNOW', 大雪: 'MAJOR SNOW',
  冬至: 'WINTER SOLSTICE',
};

const ZODIAC_EN: Record<string, string> = {
  鼠: 'RAT', 牛: 'OX', 虎: 'TIGER', 兔: 'RABBIT', 龙: 'DRAGON', 蛇: 'SNAKE',
  马: 'HORSE', 羊: 'GOAT', 猴: 'MONKEY', 鸡: 'ROOSTER', 狗: 'DOG', 猪: 'PIG',
};

const DIR_EN: Record<string, string> = {
  正北: 'N', 正南: 'S', 正东: 'E', 正西: 'W',
  东北: 'NE', 东南: 'SE', 西北: 'NW', 西南: 'SW',
};

const ACTION_EN: Record<string, string> = {
  嫁娶: 'GET MARRIED', 纳采: 'ENGAGEMENT', 订盟: 'SIGN A CONTRACT', 祭祀: 'PAY RESPECTS',
  祈福: 'MAKE A WISH', 求嗣: 'BLESS FAMILY', 开光: 'BLESS HOME', 出行: 'TRAVEL FAR',
  解除: 'CLEAR CLUTTER', 动土: 'START BUILDING', 破土: 'BREAK GROUND', 修造: 'RENOVATE',
  开市: 'OPEN BUSINESS', 交易: 'MAKE A TRADE', 立券: 'SIGN A CONTRACT', 纳财: 'COLLECT WEALTH',
  入宅: 'MOVE HOUSE', 移徙: 'RELOCATE', 安床: 'ARRANGE BED', 栽种: 'PLANT TREES',
  纳畜: 'ADOPT PET', 牧养: 'TEND GARDEN', 竖柱: 'RAISE PILLAR', 上梁: 'SET ROOFBEAM',
  安葬: 'FUNERAL AFFAIRS', 启攒: 'HONOR ANCESTORS', 伐木: 'CUT TIMBER', 拆卸: 'TEAR DOWN',
  会亲友: 'MEET FRIENDS', 进人口: 'WELCOME GUEST', 裁衣: 'BUY CLOTHES', 沐浴: 'REFRESH SELF',
  理发: 'GET A HAIRCUT', 扫舍: 'CLEAN HOUSE', 求医: 'SEE A DOCTOR', 治病: 'HAVE SURGERY',
  造车器: 'CRAFT WORK', 置产: 'BUY PROPERTY', 出货财: 'LEND MONEY', 安香: 'LIGHT INCENSE',
  谢土: 'THANK EARTH', 行丧: 'MOURN LOSS', 词讼: 'AVOID DISPUTE', 赴任: 'START NEW JOB',
  入学: 'START SCHOOL', 经络: 'WEAVE & PLAN', 酝酿: 'BREW & CREATE', 塞穴: 'SEAL GAPS',
};

const ALL_ZODIACS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];

const LUCKY_PHRASES = [
  '萬事勝意', '平安喜樂', '日日是好日', '風禾盡起',
  '歲歲常歡愉', '順遂無虞', '山海皆可平', '所願皆所得',
  '心安是歸處', '自有清風來', '吉光片羽', '萬象更新',
];

const LUCKY_PHRASES_EN = [
  'ALL THINGS ALIGN IN YOUR FAVOR.',
  'PEACE AND QUIET JOY AHEAD.',
  'EVERY DAY IS A GOOD DAY.',
  'FAVORABLE WINDS ARE RISING.',
  'ENDURING JOY THROUGH THE SEASONS.',
  'SMOOTH PATHS, ZERO WORRIES.',
  'MOUNTAINS AND SEAS YIELD TO YOU.',
  'WHAT YOU WISH SHALL ARRIVE.',
  'WHERE THE HEART RESTS IS HOME.',
  'A CLEAR BREEZE FINDS ITS WAY.',
  'PRECIOUS FRAGMENTS OF GOOD LUCK.',
  'EVERYTHING RENEWS IN HARMONY.',
];

function mapActions(list: string[], fallback: string[]): string[] {
  const out: string[] = [];
  for (const item of list) {
    const en = ACTION_EN[item];
    if (en && !out.includes(en)) out.push(en);
    if (out.length === 3) break;
  }
  for (const fb of fallback) {
    if (out.length >= 3) break;
    if (!out.includes(fb)) out.push(fb);
  }
  return out;
}

export function getCalendarDayInfo(dateStr: string): CalendarDayInfo {
  const [y, m, d] = dateStr.split('-').map(Number);
  const safeDate = Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)
    ? new Date(y, m - 1, d)
    : new Date();

  const year = safeDate.getFullYear();
  const month = safeDate.getMonth() + 1;
  const day = safeDate.getDate();

  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();
  const dow = safeDate.getDay();

  // Next solar term
  const nextJq = lunar.getNextJieQi(true);
  const jqName = nextJq.getName();
  const jqSolar = nextJq.getSolar();
  const nextSolarTermDate = `${jqSolar.getMonth()}.${String(jqSolar.getDay()).padStart(2, '0')}`;

  // 12 shichen lucky/unlucky
  const timeLabels = ['23', '1', '3', '5', '7', '9', '11', '13', '15', '17', '19', '21'];
  const lunarTimes = lunar.getTimes().slice(0, 12);
  const hours: HourLuck[] = timeLabels.map((t, i) => {
    const lt = lunarTimes[i];
    const luckStr = lt?.getTianShenLuck?.() || '吉';
    return {
      top: t,
      bottom: timeLabels[(i + 1) % 12],
      luck: luckStr === '凶' ? '凶' : '吉',
    };
  });

  // 4 Zodiacs of the day (excluding today's clashing zodiac)
  const chongZodiac = lunar.getDayChongShengXiao();
  const seedIdx = (year + month * 3 + day * 5) % ALL_ZODIACS.length;
  const zodiacs: string[] = [];
  for (let i = 0; i < ALL_ZODIACS.length && zodiacs.length < 4; i++) {
    const z = ALL_ZODIACS[(seedIdx + i * 5) % ALL_ZODIACS.length];
    if (z !== chongZodiac && !zodiacs.includes(z)) zodiacs.push(z);
  }

  const lunarMonthAbs = Math.abs(lunar.getMonth());
  const zodiac = lunar.getYearShengXiao();

  const phraseIdx = (year * 13 + month * 7 + day) % LUCKY_PHRASES.length;
  const luckySlots = hours.filter((h) => h.luck === '吉').slice(0, 2);
  const pad2 = (s: string) => s.padStart(2, '0');
  const luckyHoursPair: [string, string] = [
    luckySlots[0] ? `${pad2(luckySlots[0].top)}-${pad2(luckySlots[0].bottom)}` : '23-01',
    luckySlots[1] ? `${pad2(luckySlots[1].top)}-${pad2(luckySlots[1].bottom)}` : '03-05',
  ];
  const luckyHoursSummary = luckyHoursPair.join(' · ');
  const luckyCount = hours.filter((h) => h.luck === '吉').length;
  const fortuneLevel: '上吉' | '中吉' | '平吉' =
    luckyCount >= 8 ? '上吉' : luckyCount >= 6 ? '中吉' : '平吉';

  return {
    year,
    month,
    day,
    monthEn: MONTHS_EN[month - 1],
    monthCn: MONTHS_CN[month - 1],
    weekdayEn: WEEKDAYS_EN[dow],
    weekdayCn: WEEKDAYS_CN[dow],
    nextSolarTermDate,
    nextSolarTermEn: SOLAR_TERMS_EN[jqName] || 'SOLAR TERM',
    nextSolarTermCn: jqName,
    lunarMonthEn: LUNAR_MONTHS_EN[lunarMonthAbs] || 'FIRST MONTH',
    lunarDayNum: String(lunar.getDay()),
    lunarShortCn: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
    ganZhiYear: lunar.getYearInGanZhi(),
    ganZhiDay: lunar.getDayInGanZhi(),
    badgeSub: ZODIAC_EN[zodiac] || 'YEAR',
    hours,
    yiCn: lunar.getDayYi().slice(0, 4),
    jiCn: lunar.getDayJi().slice(0, 4),
    yiEn: mapActions(lunar.getDayYi(), ['MEET FRIENDS', 'MAKE A TRADE', 'TRAVEL FAR']),
    jiEn: mapActions(lunar.getDayJi(), ['BUY PROPERTY', 'LEND MONEY', 'HAVE SURGERY']),
    godHappiness: DIR_EN[lunar.getDayPositionXiDesc()] || 'SE',
    godNobility: DIR_EN[lunar.getDayPositionYangGuiDesc()] || 'NE',
    godWealth: DIR_EN[lunar.getDayPositionCaiDesc()] || 'N',
    zodiacs,
    luckyPhrase: LUCKY_PHRASES[phraseIdx],
    luckyPhraseEn: LUCKY_PHRASES_EN[phraseIdx],
    luckyHoursSummary,
    luckyHoursPair,
    fortuneLevel,
  };
}

export function formatDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
