// Frame order follows the slots in GGG's PoE2 1.0.0 data.json and background atlas metadata.
export const POE2_PORTRAIT_EXPORT_REVISION = '73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18'

export const POE2_PORTRAIT_SHEETS = {
  Druid: {
    columns: 2, rows: 2,
    ascendancies: [['Druid1', 'Oracle'], ['Druid2', 'Shaman'], ['Druid3', null]],
  },
  Duelist: {
    columns: 2, rows: 2,
    ascendancies: [['Duelist1', 'Master at Arms'], ['Duelist2', 'Knight'], ['Duelist3', null]],
  },
  Huntress: {
    columns: 2, rows: 2,
    ascendancies: [['Huntress1', 'Amazon'], ['Huntress2', 'Spirit Walker'], ['Huntress3', 'Ritualist']],
  },
  Mercenary: {
    columns: 2, rows: 2,
    ascendancies: [['Mercenary1', 'Tactician'], ['Mercenary2', 'Witchhunter'], ['Mercenary3', 'Gemling Legionnaire']],
  },
  Monk: {
    columns: 2, rows: 2,
    ascendancies: [['Monk1', 'Martial Artist'], ['Monk2', 'Invoker'], ['Monk3', 'Acolyte of Chayula']],
  },
  Ranger: {
    columns: 2, rows: 2,
    ascendancies: [['Ranger1', 'Deadeye'], ['Ranger2', null], ['Ranger3', 'Pathfinder']],
  },
  Shadow: {
    columns: 2, rows: 2,
    ascendancies: [['Shadow1', 'Assassin'], ['Shadow2', 'Infiltrator'], ['Shadow3', null]],
  },
  Sorceress: {
    columns: 2, rows: 2,
    ascendancies: [['Sorceress1', 'Stormweaver'], ['Sorceress2', 'Chronomancer'], ['Sorceress3', 'Disciple of Varashta']],
  },
  Warrior: {
    columns: 2, rows: 2,
    ascendancies: [['Warrior1', 'Titan'], ['Warrior2', 'Warbringer'], ['Warrior3', 'Smith of Kitava']],
  },
  Witch: {
    columns: 3, rows: 2,
    ascendancies: [['Witch1', 'Infernalist'], ['Witch2', 'Blood Mage'], ['Witch3', 'Lich'], ['Witch3b', 'Abyssal Lich']],
  },
} satisfies Record<string, { columns: number; rows: number; ascendancies: [id: string, name: string | null][] }>
