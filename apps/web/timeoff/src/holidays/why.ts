import { t } from '../i18n';

/**
 * Why a day is a public holiday, in a sentence anybody can follow, and a
 * picture for it: what a person new to a country, or to a region of their
 * own, wants to know about a day off they did not expect.
 *
 * ponytail: matched on the holiday's name, in the languages the country packs
 * write them in. A holiday HR adds under a name of its own gets the plain
 * line for its layer. Time Off naming each holiday's kind would replace the
 * matching, and the packs could then carry their own sentences.
 */

export interface Why {
  /** A picture for the day, as an emoji: no asset to fetch, drawn by the reader's own device. */
  readonly art: string;
  readonly text: string;
}

/** Lower case, without accents: "Asunción (trasladada)" as "asuncion (trasladada)". */
const plain = (name: string): string => name.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase();

/** The first match wins, so a narrower name stands before a wider one. */
const KINDS: readonly (readonly [RegExp, string, () => string])[] = [
  [
    /2nd january/u,
    '🥂',
    () =>
      t(
        'holidays.why.second_january',
        'Scotland keeps a second day off after Hogmanay, its New Year celebration.',
      ),
  ],
  [
    /ano nuevo|neujahr|new year|cap d'any/u,
    '🎆',
    () =>
      t(
        'holidays.why.new_year',
        'The first day of the year. Most of the world begins the calendar with a day off.',
      ),
  ],
  [
    /epifan|heilige drei konige|epiphany|reyes/u,
    '👑',
    () =>
      t(
        'holidays.why.epiphany',
        'Marks the visit of the Three Kings to the infant Jesus. In Spain it is the day children get their presents.',
      ),
  ],
  [
    /san jose/u,
    '🪚',
    () =>
      t(
        'holidays.why.san_jose',
        'The feast of Saint Joseph, a carpenter. In Spain it is also Father’s Day.',
      ),
  ],
  [
    /internationaler frauentag|women/u,
    '💜',
    () =>
      t(
        'holidays.why.womens_day',
        'International Women’s Day. Berlin made it a public holiday in 2019.',
      ),
  ],
  [
    /jueves santo|maundy/u,
    '🍞',
    () =>
      t('holidays.why.maundy_thursday', 'The Thursday before Easter, remembering the Last Supper.'),
  ],
  [
    /viernes santo|karfreitag|good friday|divendres sant/u,
    '✝️',
    () =>
      t(
        'holidays.why.good_friday',
        'The Friday before Easter, when Christians remember the crucifixion of Jesus.',
      ),
  ],
  [
    /ostermontag|easter monday|pasqua florida|lunes de pascua/u,
    '🐣',
    () =>
      t(
        'holidays.why.easter_monday',
        'The day after Easter Sunday, which celebrates the resurrection of Jesus.',
      ),
  ],
  [
    /early may/u,
    '🌼',
    () =>
      t(
        'holidays.why.early_may',
        'A bank holiday on the first Monday of May, the United Kingdom’s May Day.',
      ),
  ],
  [
    /spring bank/u,
    '🌸',
    () =>
      t(
        'holidays.why.spring_bank',
        'A day off on the last Monday of May. It replaced the older Whit Monday holiday.',
      ),
  ],
  [
    /summer bank/u,
    '☀️',
    () =>
      t(
        'holidays.why.summer_bank',
        'A late-summer day off, one of the original bank holidays of 1871.',
      ),
  ],
  [
    /world cup/u,
    '⚽',
    () => t('holidays.why.world_cup', 'A one-off bank holiday for the World Cup.'),
  ],
  [
    /comunidad de madrid/u,
    '🏛️',
    () =>
      t(
        'holidays.why.dos_de_mayo',
        'Remembers 2 May 1808, when Madrid rose against Napoleon’s troops.',
      ),
  ],
  [
    /san isidro/u,
    '🌾',
    () =>
      t(
        'holidays.why.san_isidro',
        'Saint Isidore, a farm labourer, is the patron saint of Madrid. The city celebrates with open-air festivities.',
      ),
  ],
  [
    /almudena/u,
    '⛪',
    () =>
      t(
        'holidays.why.almudena',
        'The feast of the Virgin of Almudena, patron of the city of Madrid.',
      ),
  ],
  [
    /diada/u,
    '🎗️',
    () =>
      t(
        'holidays.why.diada',
        'Catalonia’s national day, remembering the fall of Barcelona in 1714.',
      ),
  ],
  [
    /sant joan/u,
    '🔥',
    () =>
      t(
        'holidays.why.sant_joan',
        'Midsummer in Catalonia, celebrated the night before with bonfires and fireworks.',
      ),
  ],
  [
    /la merce/u,
    '🎉',
    () =>
      t(
        'holidays.why.la_merce',
        'Barcelona’s biggest festival, for its patron, Our Lady of Mercy.',
      ),
  ],
  [
    /day after thanksgiving/u,
    '🍂',
    () =>
      t(
        'holidays.why.day_after_thanksgiving',
        'The Friday after Thanksgiving, given by many employers so the weekend runs four days.',
      ),
  ],
  [
    /thanksgiving/u,
    '🦃',
    () =>
      t(
        'holidays.why.thanksgiving',
        'A harvest holiday for giving thanks, kept with a shared family meal.',
      ),
  ],
  [
    /fiesta del trabajo|tag der arbeit|labour day|labor day|may day|festa del treball/u,
    '🛠️',
    () => t('holidays.why.labour_day', 'Honours workers and the labour movement.'),
  ],
  [
    /asuncion|maria himmelfahrt|assumption/u,
    '🌿',
    () =>
      t(
        'holidays.why.assumption',
        'The Catholic feast of the Assumption of Mary, at the height of summer.',
      ),
  ],
  [
    /christi himmelfahrt|ascension/u,
    '☁️',
    () =>
      t(
        'holidays.why.ascension',
        'Forty days after Easter, marking the ascension of Jesus. In Germany it is also Father’s Day.',
      ),
  ],
  [
    /pfingstmontag|segona pasqua|whit monday|pentecost/u,
    '🕊️',
    () =>
      t(
        'holidays.why.whit_monday',
        'The day after Pentecost, which falls fifty days after Easter.',
      ),
  ],
  [
    /fronleichnam|corpus christi/u,
    '🌺',
    () =>
      t(
        'holidays.why.corpus_christi',
        'A Catholic feast sixty days after Easter, often marked with street processions.',
      ),
  ],
  [
    /deutschen einheit/u,
    '🤝',
    () =>
      t(
        'holidays.why.german_unity',
        'Marks 3 October 1990, when East and West Germany became one country again.',
      ),
  ],
  [
    /fiesta nacional/u,
    '⛵',
    () =>
      t(
        'holidays.why.fiesta_nacional',
        'Spain’s national day, on the date Columbus first reached the Americas in 1492.',
      ),
  ],
  [
    /columbus/u,
    '🧭',
    () =>
      t(
        'holidays.why.columbus',
        'Marks Columbus reaching the Americas in 1492. Many places now keep it as Indigenous Peoples’ Day.',
      ),
  ],
  [
    /reformationstag/u,
    '📜',
    () =>
      t(
        'holidays.why.reformation',
        'Remembers Martin Luther publishing his ninety-five theses in 1517, the start of the Reformation.',
      ),
  ],
  [
    /todos los santos|allerheiligen|all saints|tots sants/u,
    '🕯️',
    () =>
      t(
        'holidays.why.all_saints',
        'A day to remember the saints and, by custom, to visit the graves of family.',
      ),
  ],
  [
    /constitucion/u,
    '📜',
    () =>
      t(
        'holidays.why.constitution_es',
        'Marks the 1978 referendum in which Spain approved its democratic constitution.',
      ),
  ],
  [
    /inmaculada|immaculate/u,
    '✨',
    () =>
      t(
        'holidays.why.immaculate',
        'A Catholic feast honouring Mary, who is the patron saint of Spain.',
      ),
  ],
  [
    /2\. weihnachtstag|boxing day|sant esteve/u,
    '🎁',
    () =>
      t(
        'holidays.why.boxing_day',
        'The day after Christmas, traditionally for visiting family and giving gifts.',
      ),
  ],
  [
    /navidad|weihnachtstag|christmas|nadal/u,
    '🎄',
    () =>
      t(
        'holidays.why.christmas',
        'Christmas Day, celebrating the birth of Jesus, and for many a day with family.',
      ),
  ],
  [
    /st andrew/u,
    '💙',
    () => t('holidays.why.st_andrew', 'The feast of Saint Andrew, the patron saint of Scotland.'),
  ],
  [
    /martin luther king/u,
    '✊',
    () =>
      t('holidays.why.mlk', 'Honours Martin Luther King Jr. and the civil rights movement he led.'),
  ],
  [
    /memorial day/u,
    '🎖️',
    () =>
      t(
        'holidays.why.memorial_day',
        'Remembers those who died serving in the United States armed forces.',
      ),
  ],
  [
    /juneteenth/u,
    '🎊',
    () =>
      t(
        'holidays.why.juneteenth',
        'Marks 19 June 1865, when the last enslaved people in Texas learned they were free.',
      ),
  ],
  [
    /veterans day/u,
    '🎖️',
    () =>
      t(
        'holidays.why.veterans_day',
        'Honours everyone who has served in the armed forces, on the anniversary of the end of the First World War.',
      ),
  ],
  [
    /canada day/u,
    '🍁',
    () => t('holidays.why.canada_day', 'Marks 1 July 1867, when Canada became a country.'),
  ],
  [
    /victoria day/u,
    '👑',
    () =>
      t(
        'holidays.why.victoria_day',
        'Marks Queen Victoria’s birthday, and by custom the start of summer in Canada.',
      ),
  ],
  [
    /civic holiday/u,
    '🏙️',
    () =>
      t(
        'holidays.why.civic_holiday',
        'A summer day off on the first Monday of August, named differently from province to province.',
      ),
  ],
  [
    /family day/u,
    '🏡',
    () => t('holidays.why.family_day', 'A winter day off set aside for time with family.'),
  ],
  [
    /republic day/u,
    '🏛️',
    () =>
      t(
        'holidays.why.republic_day',
        'Marks 26 January 1950, when India’s constitution came into force.',
      ),
  ],
  [
    /gandhi/u,
    '🕊️',
    () =>
      t(
        'holidays.why.gandhi_jayanti',
        'The birthday of Mahatma Gandhi, who led India’s non-violent struggle for independence.',
      ),
  ],
  [
    /deepavali|diwali/u,
    '🪔',
    () =>
      t(
        'holidays.why.deepavali',
        'The festival of lights, celebrating the victory of light over darkness.',
      ),
  ],
  [
    /ganesh/u,
    '🐘',
    () =>
      t(
        'holidays.why.ganesh_chaturthi',
        'Celebrates the birth of Ganesha, the elephant-headed god of new beginnings.',
      ),
  ],
  [
    /rajyotsava/u,
    '🎉',
    () =>
      t(
        'holidays.why.rajyotsava',
        'Marks 1 November 1956, when the state of Karnataka was formed.',
      ),
  ],
  [
    /sankranti/u,
    '🪁',
    () =>
      t(
        'holidays.why.sankranti',
        'A harvest festival marking the sun’s turn northward, celebrated with kites.',
      ),
  ],
  [
    /ugadi/u,
    '🌱',
    () => t('holidays.why.ugadi', 'New Year’s Day in Karnataka, Andhra Pradesh and Telangana.'),
  ],
  [
    /vijayadashami|dussehra/u,
    '🏹',
    () =>
      t(
        'holidays.why.vijayadashami',
        'The end of Navaratri, celebrating the victory of good over evil.',
      ),
  ],
  [
    /independence day/u,
    '🎇',
    () =>
      t('holidays.why.independence_day', 'Marks the day the country declared its independence.'),
  ],
];

/** Why `name` is a day off, and a picture for it; the layer's plain line when the name is not known. */
export function whyOf(name: string, layer: string): Why {
  const asked = plain(name);
  const known = KINDS.find(([names]) => names.test(asked));
  if (known !== undefined) return { art: known[1], text: known[2]() };
  return {
    art: '🗓️',
    text:
      layer === 'regional'
        ? t('holidays.why.regional', 'A public holiday in your region.')
        : layer === 'city'
          ? t('holidays.why.city', 'A public holiday in your city.')
          : layer === 'national'
            ? t('holidays.why.national', 'A public holiday across the country.')
            : t('holidays.why.other', 'A public holiday where you work.'),
  };
}
