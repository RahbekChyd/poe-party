# Character portraits

## Path of Exile 1

Place PoE1 portrait PNG files here using these exact names.

Classes:
- `classes/Marauder.png`
- `classes/Ranger.png`
- `classes/Witch.png`
- `classes/Duelist.png`
- `classes/Templar.png`
- `classes/Shadow.png`
- `classes/Scion.png`

Ascendancies:
- `ascendancies/Juggernaut.png`
- `ascendancies/Berserker.png`
- `ascendancies/Chieftain.png`
- `ascendancies/Raider.png`
- `ascendancies/Deadeye.png`
- `ascendancies/Pathfinder.png`
- `ascendancies/Necromancer.png`
- `ascendancies/Occultist.png`
- `ascendancies/Elementalist.png`
- `ascendancies/Slayer.png`
- `ascendancies/Gladiator.png`
- `ascendancies/Champion.png`
- `ascendancies/Inquisitor.png`
- `ascendancies/Hierophant.png`
- `ascendancies/Guardian.png`
- `ascendancies/Assassin.png`
- `ascendancies/Saboteur.png`
- `ascendancies/Trickster.png`
- `ascendancies/Ascendant.png`

Behavior:
- If a member is ascended, the UI looks for the ascendancy image first.
- If a member is unascended, the UI falls back to the base class image.
- If no matching image exists yet, the UI falls back to the built-in gradient card art.

## Path of Exile 2

The app loads official class and ascendancy artwork from the [GGG 1.0 passive-tree export](https://github.com/grindinggear/poe2-skilltree-export/tree/73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18). The portrait manifest pairs the class names, ascendancy IDs and display names in `data.json` with frames in `assets/background-*.json`. The frame shows class initials and a gradient when the artwork is unavailable.

Grinding Gear Games retains the rights to the artwork. The repository license covers PoE Party source code.
