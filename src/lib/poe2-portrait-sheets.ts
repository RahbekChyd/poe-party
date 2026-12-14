// Frame order follows the named slots in GGG's PoE2 1.0.0 data.json and background atlas metadata.
export const POE2_PORTRAIT_EXPORT_REVISION = '73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18'

export const POE2_PORTRAIT_SHEETS = {
  Druid: { columns: 2, rows: 2, ascendancies: ['Oracle', 'Shaman', null] },
  Duelist: { columns: 2, rows: 2, ascendancies: ['Master at Arms', 'Knight', null] },
  Huntress: { columns: 2, rows: 2, ascendancies: ['Amazon', 'Spirit Walker', 'Ritualist'] },
  Mercenary: { columns: 2, rows: 2, ascendancies: ['Tactician', 'Witchhunter', 'Gemling Legionnaire'] },
  Monk: { columns: 2, rows: 2, ascendancies: ['Martial Artist', 'Invoker', 'Acolyte of Chayula'] },
  Ranger: { columns: 2, rows: 2, ascendancies: ['Deadeye', null, 'Pathfinder'] },
  Shadow: { columns: 2, rows: 2, ascendancies: ['Assassin', 'Infiltrator', null] },
  Sorceress: { columns: 2, rows: 2, ascendancies: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'] },
  Warrior: { columns: 2, rows: 2, ascendancies: ['Titan', 'Warbringer', 'Smith of Kitava'] },
  Witch: { columns: 3, rows: 2, ascendancies: ['Infernalist', 'Blood Mage', 'Lich', 'Abyssal Lich'] },
} satisfies Record<string, { columns: number; rows: number; ascendancies: Array<string | null> }>
