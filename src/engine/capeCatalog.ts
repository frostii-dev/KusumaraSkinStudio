export type CapeCategory =
  | 'event'
  | 'ownership'
  | 'staff'
  | 'community'
  | 'personal'
  | 'holiday';

export interface OfficialCapeEntry {
  id: string;
  name: string;
  category: CapeCategory;
  year: number;
  releaseDate: string;
  edition:
    | 'Java Edition'
    | 'Bedrock Edition'
    | 'Java & Bedrock'
    | 'Xbox 360 Edition'
    | 'Console Edition';
  description: string;
  sourceLabel: string;
  sourceUrl: string;
  wikiUrl: string;
  textureHash?: string;
  /** Relative URL served cleanly from /public/capes/<id>.png under any Vite base path */
  textureUrl: string;
  width: 64;
  height: 32;
}

export interface CustomCapeAsset {
  id: 'custom';
  name: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  frontThumbnailUrl: string;
  sheetThumbnailUrl: string;
  isHd: boolean;
  fileSizeBytes?: number;
}

export const CAPE_CATEGORY_LABELS: Record<CapeCategory | 'all', string> = {
  all: 'All Capes',
  event: 'Events & Promos',
  ownership: 'Migration & Editions',
  staff: 'Mojang & Studio Staff',
  community: 'Community & Contests',
  personal: 'Personal & Special',
  holiday: 'Holiday & Temporary',
};

const MOJANG_TEX_BASE = 'https://textures.minecraft.net/texture/';
const WIKI_BASE = 'https://minecraft.wiki/w/';

function mojangCape(
  entry: Omit<OfficialCapeEntry, 'textureUrl' | 'sourceLabel' | 'sourceUrl' | 'wikiUrl' | 'width' | 'height'> & {
    textureHash: string;
    wikiSlug: string;
  },
): OfficialCapeEntry {
  return {
    id: entry.id,
    name: entry.name,
    category: entry.category,
    year: entry.year,
    releaseDate: entry.releaseDate,
    edition: entry.edition,
    description: entry.description,
    sourceLabel: 'Mojang Texture Service (textures.minecraft.net)',
    sourceUrl: `${MOJANG_TEX_BASE}${entry.textureHash}`,
    wikiUrl: `${WIKI_BASE}${entry.wikiSlug}`,
    textureHash: entry.textureHash,
    textureUrl: `./capes/${entry.id}.png`,
    width: 64,
    height: 32,
  };
}

function wikiArchiveCape(
  entry: Omit<OfficialCapeEntry, 'textureUrl' | 'sourceLabel' | 'sourceUrl' | 'wikiUrl' | 'width' | 'height'> & {
    wikiSlug: string;
  },
): OfficialCapeEntry {
  const wikiUrl = `${WIKI_BASE}${entry.wikiSlug}`;
  return {
    id: entry.id,
    name: entry.name,
    category: entry.category,
    year: entry.year,
    releaseDate: entry.releaseDate,
    edition: entry.edition,
    description: entry.description,
    sourceLabel: 'Minecraft Wiki Official Archive (minecraft.wiki)',
    sourceUrl: wikiUrl,
    wikiUrl,
    textureUrl: `./capes/${entry.id}.png`,
    width: 64,
    height: 32,
  };
}

/**
 * Modular registry of officially documented Minecraft capes sourced from Mojang's
 * texture service (`textures.minecraft.net`) and the Minecraft Wiki archive.
 * New entries can be appended here without touching the renderer or gallery UI.
 */
export const OFFICIAL_CAPES: readonly OfficialCapeEntry[] = [
  // Migration, Ownership & Edition Capes
  mojangCape({
    id: 'migrator',
    name: 'Migrator Cape',
    category: 'ownership',
    year: 2021,
    releaseDate: 'Jul 9, 2021',
    edition: 'Java Edition',
    description:
      'Awarded to Java Edition players who migrated legacy Mojang accounts to Microsoft accounts during the 2021–2023 migration campaign.',
    textureHash: '2340c0e03dd24a11b15a8b33c2a7e9e32abb2051b2481d0ba7defd635ca7a933',
    wikiSlug: 'Migrator_Cape',
  }),
  mojangCape({
    id: 'vanilla',
    name: 'Vanilla Cape',
    category: 'ownership',
    year: 2022,
    releaseDate: 'Aug 31, 2022',
    edition: 'Java & Bedrock',
    description:
      'Distributed to players who owned both Java Edition and Bedrock Edition on PC prior to the June 6, 2022 unified bundle.',
    textureHash: 'f9a76537647989f9a0b6d001e320dac591c359e9e61a31f4ce11c88f207f0ad4',
    wikiSlug: 'Vanilla_Cape',
  }),
  mojangCape({
    id: 'pan',
    name: 'Pan Cape',
    category: 'ownership',
    year: 2020,
    releaseDate: 'Feb 12, 2020 (BE) / May 8, 2025 (JE)',
    edition: 'Java & Bedrock',
    description:
      'Pancake-themed cape initially granted free to all Bedrock Edition Character Creator players and later rolled out to Java Edition accounts.',
    textureHash: '28de4a81688ad18b49e735a273e086c18f1e3966956123ccb574034c06f5d336',
    wikiSlug: 'Pan_Cape',
  }),
  mojangCape({
    id: 'common',
    name: 'Common Cape',
    category: 'ownership',
    year: 2025,
    releaseDate: 'May 6, 2025',
    edition: 'Java & Bedrock',
    description:
      'Classic grass-block cape granted to players signing into Minecraft: Bedrock Edition with a Microsoft account during the 2025–2026 campaign.',
    textureHash: '5ec930cdd2629c8771655c60eebeb867b4b6559b0e6d3bc71c40c96347fa03f0',
    wikiSlug: 'Common_Cape',
  }),
  mojangCape({
    id: 'hero',
    name: 'Hero Cape',
    category: 'ownership',
    year: 2026,
    releaseDate: 'Sep 29, 2026',
    edition: 'Java & Bedrock',
    description:
      'Royal red Hero Cape adapted from Minecraft Dungeons and awarded for logging into Minecraft Dungeons and Minecraft Dungeons II.',
    textureHash: 'bb384a1079b9a6f2811520c7991b6e8150d02e5a96457e44509e30822f72f38e',
    wikiSlug: 'Hero_Cape',
  }),
  mojangCape({
    id: 'twisted',
    name: 'Twisted Cape',
    category: 'ownership',
    year: 2026,
    releaseDate: 'Sep 29, 2026',
    edition: 'Java & Bedrock',
    description:
      'Warped Crimson/Twisted motif cape granted through pre-orders of Minecraft Dungeons II across main and companion titles.',
    textureHash: '24aafc451aa2cc34ddc7265211678585c0ef4da4d32edb75ecec1bd8b5408381',
    wikiSlug: 'Twisted_Cape',
  }),
  mojangCape({
    id: 'snow-golem',
    name: 'Snow Golem Cape',
    category: 'ownership',
    year: 2026,
    releaseDate: 'Dec 1, 2026',
    edition: 'Java & Bedrock',
    description:
      'Unlocked via promotional code redemption celebrating The Humblers Awaken release in Minecraft Dungeons II.',
    textureHash: '8ceca07cadf7ab8ece2cb9506f440ea3c69c28f6e0aec1c01b7c0e995ab40295',
    wikiSlug: 'Snow_Golem_Cape',
  }),

  // Physical & Live Convention Capes
  mojangCape({
    id: 'minecon-2011',
    name: 'MINECON 2011 Cape',
    category: 'event',
    year: 2011,
    releaseDate: 'Oct 10, 2011',
    edition: 'Java Edition',
    description:
      'The iconic red Creeper cape voted by the community and awarded to attendees of MINECON 2011 in Las Vegas.',
    textureHash: '953cac8b779fe41383e675ee2b86071a71658f2180f56fbce8aa315ea70e2ed6',
    wikiSlug: 'MINECON_2011_Cape',
  }),
  mojangCape({
    id: 'minecon-2012',
    name: 'MINECON 2012 Cape',
    category: 'event',
    year: 2012,
    releaseDate: 'Nov 24, 2012',
    edition: 'Java Edition',
    description:
      'Deep navy golden pickaxe cape (runner-up in the 2011 community vote) awarded to attendees of MINECON 2012 at Disneyland Paris.',
    textureHash: 'a2e8d97ec79100e90a75d369d1b3ba81273c4f82bc1b737e934eed4a854be1b6',
    wikiSlug: 'MINECON_2012_Cape',
  }),
  mojangCape({
    id: 'minecon-2013',
    name: 'MINECON 2013 Cape',
    category: 'event',
    year: 2013,
    releaseDate: 'Oct 30, 2013',
    edition: 'Java Edition',
    description:
      'Emerald-green piston cape distributed to attendees of MINECON 2013 in Orlando, Florida.',
    textureHash: '153b1a0dfcbae953cdeb6f2c2bf6bf79943239b1372780da44bcbb29273131da',
    wikiSlug: 'MINECON_2013_Cape',
  }),
  mojangCape({
    id: 'minecon-2015',
    name: 'MINECON 2015 Cape',
    category: 'event',
    year: 2015,
    releaseDate: 'Jul 9, 2015',
    edition: 'Java Edition',
    description:
      'Teal Iron Golem cape granted to attendees of MINECON 2015 in London.',
    textureHash: 'b0cc08840700447322d953a02b965f1d65a13a603bf64b17c803c21446fe1635',
    wikiSlug: 'MINECON_2015_Cape',
  }),
  mojangCape({
    id: 'minecon-2016',
    name: 'MINECON 2016 Cape',
    category: 'event',
    year: 2016,
    releaseDate: 'Sep 26, 2016',
    edition: 'Java Edition',
    description:
      'Dark obsidian Enderman cape awarded to attendees of MINECON 2016 in Anaheim, California.',
    textureHash: 'e7dfea16dc83c97df01a12fabbd1216359c0cd0ea42f9999b6e97c584963e980',
    wikiSlug: 'MINECON_2016_Cape',
  }),
  mojangCape({
    id: 'founders',
    name: "Founder's Cape",
    category: 'event',
    year: 2019,
    releaseDate: 'Oct 29, 2019 (BE) / May 8, 2025 (JE)',
    edition: 'Java & Bedrock',
    description:
      'Golden Creeper cape first released free in the Bedrock Marketplace during MINECON Live 2019 and later granted to Java owners.',
    textureHash: '99aba02ef05ec6aa4d42db8ee43796d6cd50e4b2954ab29f0caeb85f96bf52a1',
    wikiSlug: "Founder's_Cape",
  }),
  wikiArchiveCape({
    id: 'progress-pride',
    name: 'Progress Pride Cape',
    category: 'event',
    year: 2023,
    releaseDate: 'Aug 1, 2023',
    edition: 'Bedrock Edition',
    description:
      'Free Character Creator cape released in Bedrock Edition in celebration of Pride Month and community inclusion.',
    wikiSlug: 'Progress_Pride_Cape',
  }),
  mojangCape({
    id: 'cherry-blossom',
    name: 'Cherry Blossom Cape',
    category: 'event',
    year: 2023,
    releaseDate: 'Oct 13, 2023',
    edition: 'Java & Bedrock',
    description:
      'Pink Cherry Grove cape awarded to players who voted in the Minecraft Live 2023 Mob Vote.',
    textureHash: 'afd553b39358a24edfe3b8a9a939fa5fa4faa4d9a9c3d6af8eafb377fa05c2bb',
    wikiSlug: 'Cherry_Blossom_Cape',
  }),
  mojangCape({
    id: 'purple-heart',
    name: 'Purple Heart Cape',
    category: 'event',
    year: 2024,
    releaseDate: 'May 15, 2024',
    edition: 'Java & Bedrock',
    description:
      'Violet Twitch Drop cape unlocked during the 15 Days of Minecraft 15th Anniversary livestream campaign.',
    textureHash: 'cb40a92e32b57fd732a00fc325e7afb00a7ca74936ad50d8e860152e482cfbde',
    wikiSlug: 'Purple_Heart_Cape',
  }),
  mojangCape({
    id: '15th-anniversary',
    name: '15th Anniversary Cape',
    category: 'event',
    year: 2024,
    releaseDate: 'May 17, 2024',
    edition: 'Java & Bedrock',
    description:
      'Green classic Creeper commemorative cape claimed on minecraft.net during the 15th Anniversary celebration.',
    textureHash: 'cd9d82ab17fd92022dbd4a86cde4c382a7540e117fae7b9a2853658505a80625',
    wikiSlug: '15th_Anniversary_Cape',
  }),
  mojangCape({
    id: 'followers',
    name: "Follower's Cape",
    category: 'event',
    year: 2024,
    releaseDate: 'May 18, 2024',
    edition: 'Java & Bedrock',
    description:
      'Cyan and magenta TikTok WatchTime reward cape distributed during the 15th Anniversary celebration.',
    textureHash: '569b7f2a1d00d26f30efe3f9ab9ac817b1e6d35f4f3cfb0324ef2d328223d350',
    wikiSlug: "Follower's_Cape",
  }),
  mojangCape({
    id: 'mcc-15th-year',
    name: 'MCC 15th Year Cape',
    category: 'event',
    year: 2024,
    releaseDate: 'Jul 28, 2024',
    edition: 'Java & Bedrock',
    description:
      'Crown-emblazoned cape earned by completing all 15 challenges in the MCC x Minecraft 15th Anniversary Party event.',
    textureHash: '56c35628fe1c4d59dd52561a3d03bfa4e1a76d397c8b9c476c2f77cb6aebb1df',
    wikiSlug: 'MCC_15th_Year_Cape',
  }),
  mojangCape({
    id: 'minecraft-experience',
    name: 'Minecraft Experience Cape',
    category: 'event',
    year: 2024,
    releaseDate: 'Oct 18, 2024',
    edition: 'Java & Bedrock',
    description:
      'Villager Rescue emerald-and-brick cape awarded to visitors of the in-person Minecraft Experience: Villager Rescue exhibition.',
    textureHash: '7658c5025c77cfac7574aab3af94a46a8886e3b7722a895255fbf22ab8652434',
    wikiSlug: 'Minecraft_Experience_Cape',
  }),
  mojangCape({
    id: 'mojang-office',
    name: 'Mojang Office Cape',
    category: 'event',
    year: 2024,
    releaseDate: 'Dec 13, 2024',
    edition: 'Java & Bedrock',
    description:
      'Eyeblossom-inspired cape unlocked by finishing five daily challenges in the Eerie Mojang Office Party event server.',
    textureHash: '5c29410057e32abec02d870ecb52ec25fb45ea81e785a7854ae8429d7236ca26',
    wikiSlug: 'Mojang_Office_Cape',
  }),
  mojangCape({
    id: 'home',
    name: 'Home Cape',
    category: 'event',
    year: 2025,
    releaseDate: 'Mar 18, 2025',
    edition: 'Java & Bedrock',
    description:
      'Portal-blue Twitch WatchTime promotion cape celebrating the theatrical release of A Minecraft Movie.',
    textureHash: '1de21419009db483900da6298a1e6cbf9f1bc1523a0dcdc16263fab150693edd',
    wikiSlug: 'Home_Cape',
  }),
  mojangCape({
    id: 'menace',
    name: 'Menace Cape',
    category: 'event',
    year: 2025,
    releaseDate: 'Mar 18, 2025',
    edition: 'Java & Bedrock',
    description:
      'Nether-ember Piglin cape earned via TikTok WatchTime quests for A Minecraft Movie.',
    textureHash: 'dbc21e222528e30dc88445314f7be6ff12d3aeebc3c192054fba7e3b3f8c77b1',
    wikiSlug: 'Menace_Cape',
  }),
  mojangCape({
    id: 'yearn',
    name: 'Yearn Cape',
    category: 'event',
    year: 2025,
    releaseDate: 'Apr 2, 2025',
    edition: 'Java & Bedrock',
    description:
      'Mining-pickaxe cape awarded by completing all six quests in the A Minecraft Movie Live Event server.',
    textureHash: '308b32a9e303155a0b4262f9e5483ad4a22e3412e84fe8385a0bdd73dc41fa89',
    wikiSlug: 'Yearn_Cape',
  }),
  mojangCape({
    id: 'copper',
    name: 'Copper Cape',
    category: 'event',
    year: 2025,
    releaseDate: 'Oct 13, 2025',
    edition: 'Java & Bedrock',
    description:
      'Oxidized copper-and-verdigris cape unlocked through The Copper Age community challenge and stream drops.',
    textureHash: '5e6f3193e74cd16cdd6637d9bae5484e3a37ff2a14c2d157c659a07810b1bdca',
    wikiSlug: 'Copper_Cape',
  }),
  mojangCape({
    id: 'zombie-horse',
    name: 'Zombie Horse Cape',
    category: 'event',
    year: 2025,
    releaseDate: 'Dec 18, 2025',
    edition: 'Java & Bedrock',
    description:
      'Event challenge cape distributed during the Mounts of Mayhem winter game drop promotion.',
    textureHash: 'a3f6e4f14801f3ea55e3d95b9b4ef3b5e8802d947f669de93d6ec4b9354a436b',
    wikiSlug: 'Zombie_Horse_Cape',
  }),
  mojangCape({
    id: 'moonlight-trail',
    name: 'Moonlight Trail Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'May 15, 2026',
    edition: 'Java & Bedrock',
    description:
      'Awarded to attendees of the Minecraft Experience: Moonlight Trail in-person exhibition.',
    textureHash: 'fe8a02dfe9e390e44ff33d69feef9d3943f76d3901015bbd50f0b67722d288bd',
    wikiSlug: 'Moonlight_Trail_Cape',
  }),
  mojangCape({
    id: 'crafter',
    name: 'Crafter Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'May 30, 2026',
    edition: 'Java & Bedrock',
    description:
      'Exclusive event cape awarded to in-person attendees of TwitchCon Rotterdam 2026.',
    textureHash: '479eacefa3cdd7aca94207f36c0dd449653ddf259daf40544a5866baf05eee22',
    wikiSlug: 'Crafter_Cape',
  }),
  mojangCape({
    id: 'builder',
    name: 'Builder Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'May 30, 2026',
    edition: 'Java & Bedrock',
    description:
      'Twitch and TikTok WatchTime reward cape accompanying TwitchCon Rotterdam 2026 and the Minecraft Movie Build Challenge.',
    textureHash: '2c579968c64c1719740fd8c2a451461879b238002574fce48f7d1a7c36a1c7d4',
    wikiSlug: 'Builder_Cape',
  }),
  mojangCape({
    id: 'aurora',
    name: 'Aurora Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'Sep 29, 2026',
    edition: 'Java & Bedrock',
    description:
      'Stream drop cape earned by watching qualifying Twitch or TikTok broadcasts for Minecraft Dungeons II.',
    textureHash: '7c418dfbd37412a55e9f1425c9807a591ad10cf71b1edb576a587be9114c277f',
    wikiSlug: 'Aurora_Cape',
  }),
  mojangCape({
    id: 'pounce',
    name: 'Pounce Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'Dec 27, 2026',
    edition: 'Java & Bedrock',
    description:
      'Snowball Showdown Frosty Foxes team cape earned by completing winter event challenges.',
    textureHash: '68132f1cd400305b4f8e96657cafb8b3449aefd22cb543061a9854c80a9b51e0',
    wikiSlug: 'Pounce_Cape',
  }),
  mojangCape({
    id: 'winter-wings',
    name: 'Winter Wings Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'Dec 27, 2026',
    edition: 'Java & Bedrock',
    description:
      'Snowball Showdown Arctic Allays team cape earned by completing winter event challenges.',
    textureHash: '1c4803aeca9de2a7a493a400313d084db932e2a5f512461cbc2e5586850b55a0',
    wikiSlug: 'Winter_Wings_Cape',
  }),
  mojangCape({
    id: 'cold-shoulder',
    name: 'Cold Shoulder Cape',
    category: 'event',
    year: 2026,
    releaseDate: 'Dec 27, 2026',
    edition: 'Java & Bedrock',
    description:
      'Snowball Showdown Frozen Frostbites team cape earned by completing winter event challenges.',
    textureHash: '55032453be4d78f15d16b12c39147fbf904a25c026e977173eb16d095d81eb9b',
    wikiSlug: 'Cold_Shoulder_Cape',
  }),
  mojangCape({
    id: 'avalanche',
    name: 'Avalanche Cape',
    category: 'event',
    year: 2027,
    releaseDate: 'Jan 1, 2027',
    edition: 'Java & Bedrock',
    description:
      'Grand Snowball Showdown reward cape unlocked by completing all 56 daily icebreaker challenges or winning the event.',
    textureHash: 'c275a6908ba69d659dbe4bfbb238d976b49f466c5147942a14c1b11e3360f77a',
    wikiSlug: 'Avalanche_Cape',
  }),

  // Mojang & Studio Staff Capes
  mojangCape({
    id: 'classic-mojang',
    name: 'Classic Mojang Cape',
    category: 'staff',
    year: 2010,
    releaseDate: 'Dec 20, 2010',
    edition: 'Java Edition',
    description:
      'The very first permanent cape in Minecraft history, featuring the original Mojang emblem ("Morre.png") for Mojang AB employees.',
    textureHash: '8f120319222a9f4a104e2f5cb97b2cda93199a2ee9e1585cb8d09d6f687cb761',
    wikiSlug: 'Classic_Mojang_Cape',
  }),
  mojangCape({
    id: 'mojang',
    name: 'Mojang Cape',
    category: 'staff',
    year: 2015,
    releaseDate: 'Oct 7, 2015',
    edition: 'Java Edition',
    description:
      'Updated crimson Mojang AB employee cape bearing the modern tilted dragon/crest wordmark introduced in 2015.',
    textureHash: '5786fe99be377dfb6858859f926c4dbc995751e91cee373468c5fbf4865e7151',
    wikiSlug: 'Mojang_Cape',
  }),
  mojangCape({
    id: 'mojang-studios',
    name: 'Mojang Studios Cape',
    category: 'staff',
    year: 2021,
    releaseDate: 'Jul 25, 2021',
    edition: 'Java & Bedrock',
    description:
      'Official Mojang Studios staff cape introduced following the 2020 studio rebrand across both Java and Bedrock Editions.',
    textureHash: '9e507afc56359978a3eb3e32367042b853cddd0995d17d0da995662913fb00f7',
    wikiSlug: 'Mojang_Studios_Cape',
  }),
  wikiArchiveCape({
    id: 'microsoft-xbox',
    name: 'Microsoft Xbox Cape',
    category: 'staff',
    year: 2012,
    releaseDate: '2012',
    edition: 'Xbox 360 Edition',
    description:
      'Distinctive Xbox-green employee cape exclusively worn by Microsoft staff playing Minecraft: Xbox 360 Edition online.',
    wikiSlug: 'Xbox_Cape',
  }),
  wikiArchiveCape({
    id: '4j-studios',
    name: '4J Studios Cape',
    category: 'staff',
    year: 2012,
    releaseDate: '2012',
    edition: 'Console Edition',
    description:
      'Developer cape exclusive to 4J Studios staff, the studio behind Legacy Console Editions of Minecraft.',
    wikiSlug: '4J_Studios_Cape',
  }),

  // Community, Volunteer & Competition Capes
  mojangCape({
    id: 'translator',
    name: 'Translator Cape',
    category: 'community',
    year: 2012,
    releaseDate: 'May 16, 2012',
    edition: 'Java Edition',
    description:
      'Blue globe-and-flag Crowdin volunteer cape recognizing dedicated community localization contributors.',
    textureHash: '1bf91499701404e21bd46b0191d63239a4ef76ebde88d27e4d430ac211df681e',
    wikiSlug: 'Translator_Cape',
  }),
  mojangCape({
    id: 'chinese-translator',
    name: 'Chinese Translator Cape',
    category: 'community',
    year: 2015,
    releaseDate: 'Jun 4, 2015',
    edition: 'Java Edition',
    description:
      'Special gold-trimmed variant of the Translator Cape awarded to contributors of Minecraft’s Chinese localization.',
    textureHash: '2262fb1d24912209490586ecae98aca8500df3eff91f2a07da37ee524e7e3cb6',
    wikiSlug: 'Translator_Cape',
  }),
  mojangCape({
    id: 'moderator',
    name: 'Moderator Cape',
    category: 'community',
    year: 2014,
    releaseDate: 'Dec 25, 2014',
    edition: 'Java Edition',
    description:
      'Awarded to volunteer moderators of Mojira (the official Minecraft bug tracker) and community platforms.',
    textureHash: 'ae677f7d98ac70a533713518416df4452fe5700365c09cf45d0d156ea9396551',
    wikiSlug: 'Moderator_Cape',
  }),
  mojangCape({
    id: 'realms-mapmaker',
    name: 'Realms MapMaker Cape',
    category: 'community',
    year: 2015,
    releaseDate: 'Dec 15, 2015',
    edition: 'Java Edition',
    description:
      'Atlas & map cape presented to verified creators contributing maps to the Java Realms Content Creator Program.',
    textureHash: '17912790ff164b93196f08ba71d0e62129304776d0f347334f8a6eae509f8a56',
    wikiSlug: 'Realms_MapMaker_Cape',
  }),
  mojangCape({
    id: 'scrolls-champion',
    name: 'Scrolls Champion Cape',
    category: 'community',
    year: 2014,
    releaseDate: 'Nov 7, 2014',
    edition: 'Java Edition',
    description:
      'Granted to top weekly leaderboard players in Mojang’s tactical card game Scrolls (later Caller’s Bane).',
    textureHash: '3efadf6510961830f9fcc077f19b4daf286d502b5f5aafbd807c7bbffcaca245',
    wikiSlug: 'Scrolls_Champion_Cape',
  }),
  mojangCape({
    id: 'cobalt',
    name: 'Cobalt Cape',
    category: 'community',
    year: 2016,
    releaseDate: 'Feb 2016',
    edition: 'Java Edition',
    description:
      'Awarded to tournament winners of the Mojang-published action platformer Cobalt, inspired by the game’s wasp enemy.',
    textureHash: 'ca35c56efe71ed290385f4ab5346a1826b546a54d519e6a3ff01efa01acce81',
    wikiSlug: 'Cobalt_Cape',
  }),

  // Historical Holiday & Temporary Capes
  wikiArchiveCape({
    id: 'christmas-2010',
    name: 'Christmas 2010 Cape',
    category: 'holiday',
    year: 2010,
    releaseDate: 'Dec 25, 2010',
    edition: 'Java Edition',
    description:
      'Festive snow-and-pine cape temporarily displayed on every Java Edition player during Christmas 2010.',
    wikiSlug: '2010_holiday_capes',
  }),
  wikiArchiveCape({
    id: 'new-years-2011',
    name: 'New Year 2011 Cape',
    category: 'holiday',
    year: 2011,
    releaseDate: 'Dec 31, 2010',
    edition: 'Java Edition',
    description:
      'Purple numeral cape ("11") briefly displayed on all Java Edition players to ring in New Year’s Eve 2010/2011.',
    wikiSlug: '2010_holiday_capes',
  }),
  wikiArchiveCape({
    id: 'xbox-1st-birthday',
    name: 'Xbox 1st Birthday Cape',
    category: 'holiday',
    year: 2013,
    releaseDate: 'May 9, 2013',
    edition: 'Xbox 360 Edition',
    description:
      'Cake-themed cape from the Xbox 360 1st Birthday Skin Pack celebrating the first anniversary of Minecraft: Xbox 360 Edition.',
    wikiSlug: 'Xbox_1st_Birthday_Cape',
  }),

  // Personal & Historical Special Award Capes
  mojangCape({
    id: 'millionth-customer',
    name: 'Millionth Customer Cape',
    category: 'personal',
    year: 2011,
    releaseDate: 'Jan 12, 2011',
    edition: 'Java Edition',
    description:
      'Custom "1M" cape created personally for akronman1 after purchasing the one-millionth copy of Minecraft.',
    textureHash: '70efffaf86fe5bc089608d3cb297d3e276b9eb7a8f9f2fe6659c23a2d8b18edf',
    wikiSlug: 'Millionth_Customer_Cape',
  }),
  mojangCape({
    id: 'bacon',
    name: 'Bacon Cape',
    category: 'personal',
    year: 2011,
    releaseDate: '2011',
    edition: 'Java Edition',
    description:
      'Notable historical personal cape depicting strips of bacon, originally granted briefly to player Miclee for suggesting Pigmen.',
    textureHash: 'fd14214cd8073059e93d9c626260f5df85e5a959181537119df56cadaf5002cc',
    wikiSlug: 'Bacon_Cape',
  }),
  mojangCape({
    id: 'db',
    name: 'dB Cape',
    category: 'personal',
    year: 2011,
    releaseDate: 'Apr 21, 2011',
    edition: 'Java Edition',
    description:
      'Personal pixel-art cape created for composer and musician Danny Baranowsky (dannyBstyle).',
    textureHash: 'bcfbe84c6542a4a5c213c1cacf8979b5e913dcb4ad783a8b80e3c4a7d5c8bdac',
    wikiSlug: 'DB_Cape',
  }),
  mojangCape({
    id: 'snowman',
    name: 'Snowman Cape',
    category: 'personal',
    year: 2011,
    releaseDate: 'Aug 19, 2011',
    edition: 'Java Edition',
    description:
      'Personal snowman cape granted to JulianClark.',
    textureHash: '23ec737f18bfe4b547c95935fc297dd767bb84ee55bfd855144d279ac9bfd9fe',
    wikiSlug: 'Snowman_Cape',
  }),
  mojangCape({
    id: 'cheapsh0t',
    name: "cheapsh0t's Cape",
    category: 'personal',
    year: 2013,
    releaseDate: 'Oct 11, 2013',
    edition: 'Java Edition',
    description:
      'Personal cape assigned to Ray "cheapsh0t" Cokes, hosting the Translator cape motif.',
    textureHash: 'ca29f5dd9e94fb1748203b92e36b66fda80750c87ebc18d6eafdb0e28cc1d05f',
    wikiSlug: "Cheapsh0t's_Cape",
  }),
  mojangCape({
    id: 'spade',
    name: 'Spade Cape',
    category: 'personal',
    year: 2015,
    releaseDate: '2015',
    edition: 'Java Edition',
    description:
      'Personal golden-spade cape awarded to community modder MrMessiah (author of BetterLight / BetterGrass).',
    textureHash: '2e002d5e1758e79ba51d08d92a0f3a95119f2f435ae7704916507b6c565a7da8',
    wikiSlug: 'Spade_Cape',
  }),
  mojangCape({
    id: 'prismarine',
    name: 'Prismarine Cape',
    category: 'personal',
    year: 2016,
    releaseDate: 'Jun 20, 2016',
    edition: 'Java Edition',
    description:
      'Personal prismarine-and-trident cape awarded to modder and resource-pack artist Drullkus.',
    textureHash: 'd8f8d13a1adf9636a16c31d47f3ecc9bb8d8533108aa5ad2a01b13b1a0c55eac',
    wikiSlug: 'Prismarine_Cape',
  }),
  mojangCape({
    id: 'turtle',
    name: 'Turtle Cape',
    category: 'personal',
    year: 2018,
    releaseDate: 'Feb 5, 2018',
    edition: 'Java Edition',
    description:
      'Personal sea-turtle cape awarded to community member billyK_ who suggested adding turtles to Minecraft.',
    textureHash: '5048ea61566353397247d2b7d946034de926b997d5e66c86483dfb1e031aee95',
    wikiSlug: 'Turtle_Cape',
  }),
  mojangCape({
    id: 'valentine',
    name: 'Valentine Cape',
    category: 'personal',
    year: 2015,
    releaseDate: 'Feb 2015',
    edition: 'Java Edition',
    description:
      'Pink heart cape historically granted briefly to two specific accounts.',
    textureHash: 'e578ef995fabcf0a94768f9651ac3aaba30c59ef85d2438e9b3e0cc1d810652b',
    wikiSlug: 'Valentine_Cape',
  }),
  mojangCape({
    id: 'birthday',
    name: 'Birthday Cape',
    category: 'personal',
    year: 2021,
    releaseDate: 'Apr 30, 2021',
    edition: 'Java Edition',
    description:
      'Celebratory birthday-cake cape originating in Mojang’s customer support tools and later granted to a Mojang employee.',
    textureHash: '2056f2eebd759cce93460907186ef44e9192954ae12b227d817eb4b55627a7fc',
    wikiSlug: 'Birthday_Cape',
  }),
  mojangCape({
    id: 'oxeye',
    name: 'Oxeye Cape',
    category: 'personal',
    year: 2021,
    releaseDate: '2021',
    edition: 'Java Edition',
    description:
      'Personal cape displaying the Oxeye Game Studio emblem for colleagues of Jens Bergensten.',
    textureHash: '7706b5f5fc90329691e59277dcc66ba20572219fa8e5da472afd5235fad12cc8',
    wikiSlug: 'Oxeye_Cape',
  }),
  mojangCape({
    id: 'blueprint',
    name: 'Blueprint Cape',
    category: 'personal',
    year: 2023,
    releaseDate: '2023',
    edition: 'Java Edition',
    description:
      'Drafting-blue historical account cape briefly seen in Java Edition API records.',
    textureHash: 'fdcf48f01ec480d1d7cbec27f7ddce48c9da2be6724641109444dae58d4cd013',
    wikiSlug: 'Blueprint_Cape',
  }),
];

const CAPE_BY_ID = new Map<string, OfficialCapeEntry>(
  OFFICIAL_CAPES.map((cape) => [cape.id, cape]),
);

export function getOfficialCapeById(id: string | null | undefined): OfficialCapeEntry | null {
  if (!id) return null;
  return CAPE_BY_ID.get(id) ?? null;
}

export function filterOfficialCapes(
  capes: readonly OfficialCapeEntry[],
  query: string,
  category: CapeCategory | 'all',
): OfficialCapeEntry[] {
  const q = query.trim().toLowerCase();
  return capes.filter((cape) => {
    if (category !== 'all' && cape.category !== category) return false;
    if (!q) return true;
    return (
      cape.name.toLowerCase().includes(q) ||
      cape.description.toLowerCase().includes(q) ||
      cape.edition.toLowerCase().includes(q) ||
      cape.releaseDate.toLowerCase().includes(q) ||
      String(cape.year).includes(q)
    );
  });
}
