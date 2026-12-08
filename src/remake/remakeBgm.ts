/**
 * Tsukihime Remake (2021) Deluxe Soundtrack Router.
 *
 * Maps classic Tsukihime BGM slots (*1..*10) + active scene label to 32 curated
 * official Nintendo Switch Tsukihime Remake BGM tracks under `/static/jp/bgm_remake/`.
 *
 * Design guarantees:
 * - Never modifies script.audio.track or savedata format (saves remain 100% compatible).
 * - Normalizes runtime labels (e.g. "s20" -> "s020", "s94" -> "s094").
 * - Title Screen / non-in-game always resolves with sceneLabel=null -> `track08` (Moon Princess:re).
 * - Every classic slot 01..10 falls back cleanly to its dedicated Remake core track (`track01`..`track10`).
 */

export const REMAKE_BGM_SLUGS = new Set<string>([
  "track01", "track02", "track03", "track04", "track05",
  "track06", "track07", "track08", "track09", "track10",
  "aoko_prologue",
  "ciel_morning",
  "ciel_tea",
  "arihiko_school",
  "school_class",
  "tohno_approach",
  "tohno_sunset",
  "akiha_salon",
  "mansion_morning",
  "quiet_bedroom",
  "arc_theme",
  "arc_date",
  "night_walk",
  "chase_beasts",
  "intense_clash",
  "mystic_eyes_climax",
  "desperate_finale",
  "ciel_climax_battle",
  "gentle_sorrow",
  "farewell_ending",
  "mansion_horror",
  "ciel_sensei",
])

/**
 * Normalize runtime script labels ("s20", "s94", "s52a", "openning", "eclipse", "pd_geccha")
 * into canonical padded keys ("s020", "s094", "s52a", ...).
 */
export function normalizeBgmSceneLabel(label?: string | null): string {
  if (!label) return ""
  const clean = label.trim().toLowerCase()
  const m = clean.match(/^s(\d+)(a?)$/)
  if (m) {
    const num = m[1]
    const suffix = m[2]
    // Preserve special 2-digit+suffix scenes like s52a / s53a as-is if already 2 digits + 'a'
    if (suffix && num.length === 2) {
      return `s${num}${suffix}`
    }
    return `s${num.padStart(3, "0")}${suffix}`
  }
  return clean
}

// Scene-level Deluxe overrides: canonicalScene -> { twoDigitClassicTrack -> remakeSlug }
const SCENE_OVERRIDES: Record<string, Record<string, string>> = {
  // === Prologue & Aoko Epilogue ===
  openning: { "09": "aoko_prologue" },
  s020: { "02": "aoko_prologue" }, // 07 stays Summer Blue (track07), 02 becomes Aoko's theme
  eclipse: { "07": "aoko_prologue" }, // 08 stays Moon Princess:re (track08)

  // === Common Days 1-2: School, Ciel, Arihiko, Tohno Mansion ===
  s021: { "03": "ciel_morning" },
  s022: { "03": "ciel_morning" },
  s025: { "03": "arihiko_school" },
  s026: { "03": "arihiko_school" },
  s027: { "03": "ciel_morning" },
  s028: { "03": "ciel_tea" },
  s029: { "03": "ciel_tea" },
  s030: { "03": "ciel_tea" },
  s033: { "03": "ciel_morning" },
  s034: { "03": "ciel_morning" },
  s036: { "01": "tohno_approach" },
  s039: { "09": "tohno_approach" },
  s040: { "01": "tohno_sunset" },
  s041: { "01": "akiha_salon" },
  s043: { "01": "tohno_sunset" },
  s044: { "01": "tohno_sunset" },
  s048: { "06": "chase_beasts" },
  s049: { "07": "quiet_bedroom" },
  s051: { "02": "mansion_morning" },
  s052: { "02": "mansion_morning" },
  s054: { "02": "akiha_salon" },
  s055: { "02": "akiha_salon" },
  s056: { "02": "akiha_salon" },
  s057: { "01": "akiha_salon", "03": "school_class" },
  s064: { "03": "ciel_morning" },
  s065: { "03": "arihiko_school", "04": "mansion_horror" },
  s066: { "04": "mansion_horror" },
  s067: { "04": "mansion_horror" },
  s068: { "04": "mansion_horror", "09": "quiet_bedroom" },
  s069: { "02": "mansion_morning" },

  // === Arcueid Route & Near Side Early ===
  s073: { "02": "mansion_morning" },
  s074: { "02": "mansion_morning" },
  s075: { "09": "night_walk", "06": "chase_beasts" },
  s076: { "09": "arc_theme" },
  s081: { "01": "arc_theme", "03": "arc_date" },
  s082: { "09": "quiet_bedroom" },
  s083: { "09": "quiet_bedroom" },
  s085: { "06": "chase_beasts" },
  s087: { "01": "arc_theme", "03": "arc_date" },
  s088: { "09": "night_walk", "06": "chase_beasts" },
  s090: { "06": "chase_beasts" },
  s091: { "06": "intense_clash" },
  s094: { "09": "night_walk", "08": "arc_theme", "03": "arc_date" },
  s098: { "09": "night_walk", "08": "arc_theme" },
  s101: { "06": "intense_clash" },
  s104: { "06": "mystic_eyes_climax" }, // Nero Chaos Park Climax
  s105: { "08": "arc_theme" },
  s106: { "09": "night_walk" },
  s107: { "03": "school_class" },
  s118: { "05": "gentle_sorrow" },
  s119: { "05": "gentle_sorrow" },
  s120: { "05": "gentle_sorrow" },
  s121: { "05": "gentle_sorrow" },
  s122: { "05": "gentle_sorrow" },

  // === Arcueid Route Late & Climax ===
  s142: { "08": "night_walk" },
  s156: { "01": "arc_theme" },
  s158: { "06": "mystic_eyes_climax" }, // Roa encounter
  s160: { "08": "akiha_salon" },
  s161: { "08": "arc_theme" },
  s162: { "02": "quiet_bedroom" },
  s172: { "03": "arc_date" },
  s173: { "09": "night_walk" },
  s176: { "03": "arc_date" },
  s177: { "09": "night_walk" },
  s178: { "08": "arc_theme", "09": "night_walk" },
  s180: { "06": "mystic_eyes_climax" },
  s181: { "09": "quiet_bedroom" },
  s182: { "09": "quiet_bedroom" },
  s187: { "03": "arc_date", "05": "gentle_sorrow", "06": "desperate_finale" },
  s189: { "08": "arc_theme" },
  s193: { "08": "farewell_ending" }, // Arcueid True End (classroom farewell)
  s198: { "06": "mystic_eyes_climax" }, // School corridor Roa battle
  s199: { "06": "desperate_finale", "08": "farewell_ending" }, // Arcueid Good End

  // === Ciel Route ===
  s202: { "09": "tohno_approach" },
  s204: { "02": "mansion_morning" },
  s209a: { "03": "ciel_morning" },
  s267: { "03": "ciel_morning", "01": "ciel_tea" },
  s268: { "09": "ciel_tea" },
  s269: { "09": "ciel_tea" },
  s270: { "09": "night_walk", "06": "intense_clash" },
  s271: { "06": "desperate_finale" },
  s278: { "04": "mansion_horror" },
  s280: { "04": "mansion_horror" },
  s281: { "04": "mansion_horror" },
  s282: { "04": "mansion_horror" },
  s289a: { "08": "ciel_climax_battle" },
  s299: { "08": "ciel_climax_battle" },
  s301: { "07": "quiet_bedroom" },
  s302: { "07": "quiet_bedroom" },
  s303: { "03": "ciel_morning" },
  s308: { "06": "desperate_finale", "08": "ciel_climax_battle", "05": "farewell_ending" }, // Ciel True End
  s310: { "06": "desperate_finale", "08": "ciel_climax_battle" }, // Ciel Good End
  s500: { "06": "mystic_eyes_climax" },
  s501: { "04": "mansion_horror" },
  s504: { "05": "gentle_sorrow" },
  s505: { "05": "gentle_sorrow" },

  // === Far Side: Akiha Route ===
  s214: { "01": "tohno_sunset" },
  s217: { "06": "chase_beasts" },
  s218: { "06": "chase_beasts" },
  s234: { "03": "school_class" },
  s235: { "01": "tohno_sunset" },
  s241: { "06": "intense_clash" },
  s242: { "09": "quiet_bedroom" },
  s287: { "06": "intense_clash" },
  s288: { "06": "intense_clash" },
  s289: { "06": "intense_clash" },
  s292: { "06": "intense_clash" },
  s312: { "06": "chase_beasts" },
  s313: { "06": "chase_beasts" },
  s319: { "03": "school_class" },
  s322: { "01": "tohno_sunset" },
  s324: { "08": "akiha_salon" },
  s332: { "08": "akiha_salon" },
  s339: { "04": "mansion_horror" },
  s340: { "04": "mansion_horror" },
  s341: { "04": "mansion_horror" },
  s360: { "06": "intense_clash" },
  s361: { "08": "akiha_salon" },
  s364: { "06": "intense_clash" },
  s366: { "06": "intense_clash" },
  s367: { "06": "intense_clash" },
  s368: { "06": "intense_clash" },
  s369: { "06": "intense_clash" },
  s370: { "06": "intense_clash", "04": "mansion_horror" },
  s374: { "05": "farewell_ending" }, // Akiha True End
  s378: { "06": "desperate_finale" },
  s379: { "06": "desperate_finale" },
  s380: { "06": "desperate_finale" },
  s381: { "08": "gentle_sorrow" }, // Akiha Normal End

  // === Far Side: Hisui Route ===
  s384: { "02": "mansion_morning" },
  s385: { "02": "mansion_morning" },
  s387: { "08": "gentle_sorrow" },
  s395: { "04": "mansion_horror" },
  s396: { "06": "chase_beasts" },
  s397: { "06": "chase_beasts" },
  s401: { "08": "gentle_sorrow" },
  s404: { "06": "desperate_finale" },
  s409: { "06": "desperate_finale", "05": "farewell_ending" }, // Hisui True End
  s412: { "08": "gentle_sorrow" },
  s413: { "08": "gentle_sorrow" },

  // === Far Side: Kohaku Route ===
  s414: { "02": "mansion_morning" },
  s420: { "06": "intense_clash" },
  s421: { "06": "intense_clash" },
  s423: { "01": "mansion_morning" },
  s424: { "01": "mansion_morning" },
  s425: { "06": "desperate_finale", "05": "farewell_ending" }, // Kohaku Climax
  s427: { "06": "mystic_eyes_climax" },
  s428: { "04": "mansion_horror" },
  s429: { "08": "farewell_ending" }, // Kohaku True End

  // === Plus Disc ===
  pd_geccha: { "03": "ciel_sensei" },
  pd_geccha2: { "03": "ciel_sensei" },
  pd_experiment: { "03": "ciel_sensei" },
}

const CIEL_SENSEI_LABEL_RE = /^s5(?:1[1-9]|2[0-9]|2a|3[0-9]|3a|4[0-5])$/

export function resolveRemakeTrackSlug(trackNum: string, sceneLabel?: string | null): string {
  const padded = String(parseInt(trackNum, 10) || 1).padStart(2, "0")
  const normScene = normalizeBgmSceneLabel(sceneLabel)

  if (normScene) {
    const sceneMap = SCENE_OVERRIDES[normScene]
    if (sceneMap && sceneMap[padded] && REMAKE_BGM_SLUGS.has(sceneMap[padded])) {
      return sceneMap[padded]
    }
    // All "Teach Me, Ciel-Sensei!" corners get the official Remake Ciel-Sensei theme
    // (keep track 04 suspense intact for horror joke contrast like s514/s525).
    if (CIEL_SENSEI_LABEL_RE.test(normScene) && padded !== "04") {
      return "ciel_sensei"
    }
  }

  const fallback = `track${padded}`
  return REMAKE_BGM_SLUGS.has(fallback) ? fallback : "track08"
}
